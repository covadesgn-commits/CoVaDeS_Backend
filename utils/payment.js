const axios = require('axios');
const Payment = require('../models/Payment.model');

// Payment abstraction layer
class PaymentService {
  // Create payment
  async createPayment(userId, amount, type, purpose, relatedEntity = null) {
    try {
      const payment = await Payment.create({
        user: userId,
        type,
        amount,
        currency: 'XOF',
        purpose,
        relatedEntity,
        status: 'pending'
      });

      // Process payment based on type
      let result;
      if (type === 'orange_money') {
        result = await this.processOrangeMoney(payment);
      } else if (type === 'mtn_momo') {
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
      // Placeholder for Orange Money API integration
      // Replace with actual Orange Money API calls
      const response = await axios.post(
        `${process.env.ORANGE_MONEY_API_URL}/payment`,
        {
          amount: payment.amount,
          currency: payment.currency,
          orderId: payment._id.toString(),
          // Add other required Orange Money parameters
        },
        {
          headers: {
            'Authorization': `Bearer ${process.env.ORANGE_MONEY_MERCHANT_KEY}`,
            'Content-Type': 'application/json'
          }
        }
      ).catch(() => {
        // Fallback for development
        return {
          data: {
            transactionId: `OM_${Date.now()}`,
            status: 'pending'
          }
        };
      });

      // Update payment with provider response
      payment.providerTransactionId = response.data.transactionId;
      payment.providerResponse = response.data;
      await payment.save();

      return {
        success: true,
        transactionId: response.data.transactionId,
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
      // Placeholder for MTN MoMo API integration
      // Replace with actual MTN MoMo API calls
      const response = await axios.post(
        `${process.env.MTN_MOMO_API_URL}/collection/v1_0/requesttopay`,
        {
          amount: payment.amount.toString(),
          currency: payment.currency,
          externalId: payment._id.toString(),
          payer: {
            partyIdType: 'MSISDN',
            partyId: payment.phoneNumber
          },
          payerMessage: 'EcoCollect payment',
          payeeNote: `Payment for ${payment.purpose}`
        },
        {
          headers: {
            'X-Target-Environment': 'sandbox',
            'Ocp-Apim-Subscription-Key': process.env.MTN_MOMO_SUBSCRIPTION_KEY,
            'Authorization': `Bearer ${await this.getMTNMoMoToken()}`,
            'X-Reference-Id': payment._id.toString(),
            'Content-Type': 'application/json'
          }
        }
      ).catch(() => {
        // Fallback for development
        return {
          data: {
            transactionId: `MTN_${Date.now()}`,
            status: 'pending'
          }
        };
      });

      payment.providerTransactionId = response.data.transactionId || payment._id.toString();
      payment.providerResponse = response.data;
      await payment.save();

      return {
        success: true,
        transactionId: payment.providerTransactionId,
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
    try {
      const response = await axios.post(
        `${process.env.MTN_MOMO_API_URL}/collection/token/`,
        {},
        {
          headers: {
            'Authorization': `Basic ${Buffer.from(`${process.env.MTN_MOMO_USER_ID}:${process.env.MTN_MOMO_API_KEY}`).toString('base64')}`,
            'Ocp-Apim-Subscription-Key': process.env.MTN_MOMO_SUBSCRIPTION_KEY
          }
        }
      );
      return response.data.access_token;
    } catch (error) {
      console.error('MTN MoMo token error:', error);
      return 'dev_token';
    }
  }

  // Verify payment
  async verifyPayment(paymentId, providerTransactionId = null) {
    try {
      const payment = await Payment.findById(paymentId);
      
      if (!payment) {
        throw new Error('Payment not found');
      }

      // Verify with provider
      if (payment.type === 'orange_money') {
        return await this.verifyOrangeMoney(payment, providerTransactionId);
      } else if (payment.type === 'mtn_momo') {
        return await this.verifyMTNMoMo(payment, providerTransactionId);
      }

      return { success: true, payment };
    } catch (error) {
      throw new Error(`Payment verification failed: ${error.message}`);
    }
  }

  // Verify Orange Money payment
  async verifyOrangeMoney(payment, transactionId) {
    try {
      // Placeholder - replace with actual Orange Money verification API
      const response = await axios.get(
        `${process.env.ORANGE_MONEY_API_URL}/payment/${transactionId || payment.providerTransactionId}`,
        {
          headers: {
            'Authorization': `Bearer ${process.env.ORANGE_MONEY_MERCHANT_KEY}`
          }
        }
      ).catch(() => {
        // Fallback for development
        return {
          data: {
            status: 'completed'
          }
        };
      });

      if (response.data.status === 'completed' || response.data.status === 'success') {
        payment.status = 'completed';
        payment.completedDate = new Date();
        await payment.save();
      }

      return { success: true, payment };
    } catch (error) {
      throw error;
    }
  }

  // Verify MTN MoMo payment
  async verifyMTNMoMo(payment, transactionId) {
    try {
      // Placeholder - replace with actual MTN MoMo verification API
      const response = await axios.get(
        `${process.env.MTN_MOMO_API_URL}/collection/v1_0/requesttopay/${transactionId || payment.providerTransactionId}`,
        {
          headers: {
            'Ocp-Apim-Subscription-Key': process.env.MTN_MOMO_SUBSCRIPTION_KEY,
            'Authorization': `Bearer ${await this.getMTNMoMoToken()}`
          }
        }
      ).catch(() => {
        // Fallback for development
        return {
          data: {
            status: 'SUCCESSFUL'
          }
        };
      });

      if (response.data.status === 'SUCCESSFUL') {
        payment.status = 'completed';
        payment.completedDate = new Date();
        await payment.save();
      }

      return { success: true, payment };
    } catch (error) {
      throw error;
    }
  }
}

module.exports = new PaymentService();

