const axios = require('axios');
const Payment = require('../models/Payment.model');

function isSimulationEnabled() {
  if (process.env.PAYMENT_MODE === 'simulation') return true;
  if (process.env.PAYMENT_MODE === 'live') return false;
  return process.env.NODE_ENV !== 'production';
}

// Payment abstraction layer
class PaymentService {
  // Create payment
  async createPayment(userId, amount, type, purpose, relatedEntity = null, currency = 'GNF') {
    try {
      const payment = await Payment.create({
        user: userId,
        type,
        amount,
        currency: currency || 'GNF',
        purpose,
        relatedEntity,
        status: 'pending'
      });

      // Process payment based on type
      let result;
      if (type === 'orange_money') {
        result = await this.processOrangeMoney(payment);
      } else if (type === 'mtn_momo' || type === 'momo') {
        result = await this.processMTNMoMo(payment);
      } else {
        result = { success: true, message: 'Payment created' };
      }

      return { payment, ...result };
    } catch (error) {
      throw new Error(`Payment creation failed: ${error.message}`);
    }
  }

  // Process Orange Money payment
  async processOrangeMoney(payment) {
    try {
      const hasConfig = Boolean(process.env.ORANGE_MONEY_API_URL && process.env.ORANGE_MONEY_MERCHANT_KEY);
      let response;

      if (hasConfig) {
        try {
          response = await axios.post(
            `${process.env.ORANGE_MONEY_API_URL}/payment`,
            {
              amount: payment.amount,
              currency: payment.currency,
              orderId: payment._id.toString()
            },
            {
              headers: {
                'Authorization': `Bearer ${process.env.ORANGE_MONEY_MERCHANT_KEY}`,
                'Content-Type': 'application/json'
              },
              timeout: 15000
            }
          );
        } catch (apiErr) {
          if (!isSimulationEnabled()) {
            throw apiErr;
          }
        }
      }

      if (!response) {
        if (!isSimulationEnabled()) {
          throw new Error('Orange Money API non configurée ou indisponible en production');
        }
        response = {
          data: {
            transactionId: `OM_SIM_${Date.now()}`,
            status: 'pending',
            simulated: true
          }
        };
      }

      // Update payment with provider response
      payment.providerTransactionId = response.data.transactionId;
      payment.providerResponse = response.data;
      await payment.save();

      return {
        success: true,
        transactionId: response.data.transactionId,
        simulated: Boolean(response.data.simulated),
        message: 'Orange Money payment initiated'
      };
    } catch (error) {
      payment.status = 'failed';
      payment.failureReason = error.message;
      await payment.save();
      throw error;
    }
  }

  // Process MTN Mobile Money payment
  async processMTNMoMo(payment) {
    try {
      const hasConfig = Boolean(
        process.env.MTN_MOMO_API_URL &&
        process.env.MTN_MOMO_SUBSCRIPTION_KEY &&
        process.env.MTN_MOMO_USER_ID &&
        process.env.MTN_MOMO_API_KEY
      );
      let response;

      if (hasConfig) {
        try {
          response = await axios.post(
            `${process.env.MTN_MOMO_API_URL}/collection/v1_0/requesttopay`,
            {
              amount: payment.amount.toString(),
              currency: payment.currency,
              externalId: payment._id.toString(),
              payer: {
                partyIdType: 'MSISDN',
                partyId: payment.phoneNumber
              },
              payerMessage: 'CoVaDeS payment',
              payeeNote: `Payment for ${payment.purpose}`
            },
            {
              headers: {
                'X-Target-Environment': process.env.MTN_MOMO_ENV || 'sandbox',
                'Ocp-Apim-Subscription-Key': process.env.MTN_MOMO_SUBSCRIPTION_KEY,
                'Authorization': `Bearer ${await this.getMTNMoMoToken()}`,
                'X-Reference-Id': payment._id.toString(),
                'Content-Type': 'application/json'
              },
              timeout: 15000
            }
          );
        } catch (apiErr) {
          if (!isSimulationEnabled()) {
            throw apiErr;
          }
        }
      }

      if (!response) {
        if (!isSimulationEnabled()) {
          throw new Error('MTN MoMo API non configurée ou indisponible en production');
        }
        response = {
          data: {
            transactionId: `MTN_SIM_${Date.now()}`,
            status: 'pending',
            simulated: true
          }
        };
      }

      payment.providerTransactionId = response.data.transactionId || payment._id.toString();
      payment.providerResponse = response.data;
      await payment.save();

      return {
        success: true,
        transactionId: payment.providerTransactionId,
        simulated: Boolean(response.data.simulated),
        message: 'MTN MoMo payment initiated'
      };
    } catch (error) {
      payment.status = 'failed';
      payment.failureReason = error.message;
      await payment.save();
      throw error;
    }
  }

  // Get MTN MoMo access token
  async getMTNMoMoToken() {
    const response = await axios.post(
      `${process.env.MTN_MOMO_API_URL}/collection/token/`,
      {},
      {
        headers: {
          'Authorization': `Basic ${Buffer.from(`${process.env.MTN_MOMO_USER_ID}:${process.env.MTN_MOMO_API_KEY}`).toString('base64')}`,
          'Ocp-Apim-Subscription-Key': process.env.MTN_MOMO_SUBSCRIPTION_KEY
        },
        timeout: 15000
      }
    );
    return response.data.access_token;
  }

  // Verify payment (enforces ownership when requesterUserId is provided)
  async verifyPayment(paymentId, providerTransactionId = null, requesterUserId = null) {
    const payment = await Payment.findById(paymentId);

    if (!payment) {
      const err = new Error('Paiement introuvable');
      err.statusCode = 404;
      throw err;
    }

    if (requesterUserId && payment.user && payment.user.toString() !== requesterUserId.toString()) {
      const err = new Error('Non autorisé à vérifier ce paiement');
      err.statusCode = 403;
      throw err;
    }

    if (payment.status === 'completed') {
      return { success: true, payment };
    }

    if (payment.type === 'orange_money') {
      return await this.verifyOrangeMoney(payment, providerTransactionId);
    }
    if (payment.type === 'mtn_momo' || payment.type === 'momo') {
      return await this.verifyMTNMoMo(payment, providerTransactionId);
    }

    return { success: true, payment };
  }

  // Verify Orange Money payment
  async verifyOrangeMoney(payment, transactionId) {
    const hasConfig = Boolean(process.env.ORANGE_MONEY_API_URL && process.env.ORANGE_MONEY_MERCHANT_KEY);
    let response;

    if (hasConfig) {
      try {
        response = await axios.get(
          `${process.env.ORANGE_MONEY_API_URL}/payment/${transactionId || payment.providerTransactionId}`,
          {
            headers: {
              'Authorization': `Bearer ${process.env.ORANGE_MONEY_MERCHANT_KEY}`
            },
            timeout: 15000
          }
        );
      } catch (apiErr) {
        if (!isSimulationEnabled()) {
          throw new Error(`Vérification Orange Money échouée : ${apiErr.message}`);
        }
      }
    }

    if (!response) {
      if (!isSimulationEnabled()) {
        throw new Error('Vérification Orange Money impossible : fournisseur non configuré');
      }
      response = {
        data: {
          status: 'completed',
          simulated: true
        }
      };
    }

    if (response.data.status === 'completed' || response.data.status === 'success') {
      payment.status = 'completed';
      payment.completedDate = new Date();
      payment.providerResponse = response.data;
      await payment.save();
    }

    return { success: payment.status === 'completed', payment };
  }

  // Verify MTN MoMo payment
  async verifyMTNMoMo(payment, transactionId) {
    const hasConfig = Boolean(
      process.env.MTN_MOMO_API_URL &&
      process.env.MTN_MOMO_SUBSCRIPTION_KEY &&
      process.env.MTN_MOMO_USER_ID &&
      process.env.MTN_MOMO_API_KEY
    );
    let response;

    if (hasConfig) {
      try {
        response = await axios.get(
          `${process.env.MTN_MOMO_API_URL}/collection/v1_0/requesttopay/${transactionId || payment.providerTransactionId}`,
          {
            headers: {
              'Ocp-Apim-Subscription-Key': process.env.MTN_MOMO_SUBSCRIPTION_KEY,
              'Authorization': `Bearer ${await this.getMTNMoMoToken()}`
            },
            timeout: 15000
          }
        );
      } catch (apiErr) {
        if (!isSimulationEnabled()) {
          throw new Error(`Vérification MTN MoMo échouée : ${apiErr.message}`);
        }
      }
    }

    if (!response) {
      if (!isSimulationEnabled()) {
        throw new Error('Vérification MTN MoMo impossible : fournisseur non configuré');
      }
      response = {
        data: {
          status: 'SUCCESSFUL',
          simulated: true
        }
      };
    }

    if (response.data.status === 'SUCCESSFUL') {
      payment.status = 'completed';
      payment.completedDate = new Date();
      payment.providerResponse = response.data;
      await payment.save();
    }

    return { success: payment.status === 'completed', payment };
  }
}

module.exports = new PaymentService();
module.exports.isSimulationEnabled = isSimulationEnabled;

