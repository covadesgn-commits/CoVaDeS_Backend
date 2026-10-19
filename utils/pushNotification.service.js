const axios = require('axios');
const User = require('../models/User.model');
const Notification = require('../models/Notification.model');

/**
 * Service de gestion et d'envoi des notifications push (FCM).
 * Conçu pour fonctionner avec Firebase Admin ou via l'API FCM HTTP.
 * Si les clés Firebase ne sont pas encore configurées en production,
 * le service enregistre l'état proprement sans faire planter le flux métier.
 */
class PushNotificationService {
  constructor() {
    this.firebaseAdmin = null;
    this.isInitialized = false;
    this._initFirebase();
  }

  _initFirebase() {
    try {
      // 1. Vérification si Firebase Admin est disponible
      let admin;
      try {
        admin = require('firebase-admin');
      } catch (_) {
        admin = null;
      }

      if (admin) {
        if (admin.apps.length > 0) {
          this.firebaseAdmin = admin.app();
          this.isInitialized = true;
          return;
        }

        const serviceAccountVar = process.env.FIREBASE_SERVICE_ACCOUNT;
        if (serviceAccountVar) {
          let certObj;
          try {
            certObj = JSON.parse(serviceAccountVar);
          } catch (_) {
            certObj = serviceAccountVar; // chemin de fichier
          }

          this.firebaseAdmin = admin.initializeApp({
            credential: admin.credential.cert(certObj)
          });
          this.isInitialized = true;
          console.log('✅ [PushNotificationService] Firebase Admin initialisé avec succès');
        } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
          this.firebaseAdmin = admin.initializeApp();
          this.isInitialized = true;
          console.log('✅ [PushNotificationService] Firebase Admin initialisé via GOOGLE_APPLICATION_CREDENTIALS');
        }
      }
    } catch (err) {
      console.warn('⚠️ [PushNotificationService] Initialisation Firebase différée :', err.message);
      this.isInitialized = false;
    }
  }

  /**
   * Envoie une notification push à un utilisateur ciblé.
   * Met à jour le document Notification avec pushStatus.
   */
  async sendPushToUser(userId, { title, body, data = {}, notificationId = null }) {
    try {
      const user = await User.findById(userId).select('fcmTokens name role');
      if (!user || !user.fcmTokens || user.fcmTokens.length === 0) {
        if (notificationId) {
          await Notification.findByIdAndUpdate(notificationId, {
            pushStatus: 'no_token',
            pushError: 'Aucun jeton FCM enregistré pour cet utilisateur'
          });
        }
        return { success: false, reason: 'no_tokens' };
      }

      const tokens = user.fcmTokens.map(t => t.token).filter(Boolean);
      if (tokens.length === 0) {
        if (notificationId) {
          await Notification.findByIdAndUpdate(notificationId, { pushStatus: 'no_token' });
        }
        return { success: false, reason: 'no_tokens' };
      }

      // Si Firebase Admin est disponible
      if (this.firebaseAdmin) {
        const message = {
          tokens,
          notification: {
            title,
            body
          },
          data: Object.entries(data).reduce((acc, [k, v]) => {
            acc[k] = typeof v === 'string' ? v : JSON.stringify(v);
            return acc;
          }, {}),
          android: {
            priority: 'high',
            notification: {
              channelId: 'covades_alerts',
              priority: 'high',
              defaultSound: true,
              defaultVibrateTimings: true
            }
          }
        };

        const response = await this.firebaseAdmin.messaging().sendEachForMulticast(message);
        const invalidTokens = [];

        response.responses.forEach((resp, idx) => {
          if (!resp.success) {
            const errCode = resp.error?.code;
            if (
              errCode === 'messaging/invalid-registration-token' ||
              errCode === 'messaging/registration-token-not-registered'
            ) {
              invalidTokens.push(tokens[idx]);
            }
          }
        });

        // Nettoyage automatique des jetons invalides
        if (invalidTokens.length > 0) {
          await User.findByIdAndUpdate(userId, {
            $pull: { fcmTokens: { token: { $in: invalidTokens } } }
          });
          console.log(`🧹 [PushNotificationService] ${invalidTokens.length} jetons FCM invalides supprimés pour l'utilisateur ${userId}`);
        }

        const isDelivered = response.successCount > 0;
        if (notificationId) {
          await Notification.findByIdAndUpdate(notificationId, {
            pushStatus: isDelivered ? 'sent' : 'failed',
            pushSentAt: isDelivered ? new Date() : undefined,
            pushError: isDelivered ? null : `Échec d'envoi (${response.failureCount} erreurs)`
          });
        }

        return {
          success: isDelivered,
          successCount: response.successCount,
          failureCount: response.failureCount
        };
      }

      // Si FCM_SERVER_KEY (Legacy HTTP API) est configuré
      const serverKey = process.env.FCM_SERVER_KEY;
      if (serverKey) {
        let sentCount = 0;
        for (const token of tokens) {
          try {
            await axios.post(
              'https://fcm.googleapis.com/fcm/send',
              {
                to: token,
                notification: { title, body, sound: 'default' },
                data
              },
              {
                headers: {
                  'Authorization': `key=${serverKey}`,
                  'Content-Type': 'application/json'
                },
                timeout: 5000
              }
            );
            sentCount++;
          } catch (postErr) {
            console.warn(`[PushNotificationService] Échec token ${token}:`, postErr.message);
          }
        }

        const success = sentCount > 0;
        if (notificationId) {
          await Notification.findByIdAndUpdate(notificationId, {
            pushStatus: success ? 'sent' : 'failed',
            pushSentAt: success ? new Date() : undefined
          });
        }
        return { success, sentCount };
      }

      // Ni Firebase Admin ni FCM_SERVER_KEY ne sont configurés
      console.log(`ℹ️ [PushNotificationService] Notification push préparée pour "${title}" mais Firebase non configuré dans l'environnement. Statut enregistré : skipped.`);
      if (notificationId) {
        await Notification.findByIdAndUpdate(notificationId, {
          pushStatus: 'skipped',
          pushError: 'Configuration Firebase manquante (FIREBASE_SERVICE_ACCOUNT ou FCM_SERVER_KEY non défini)'
        });
      }

      return { success: false, reason: 'firebase_not_configured' };
    } catch (err) {
      console.error('❌ [PushNotificationService] Erreur lors de l\'envoi push :', err);
      if (notificationId) {
        await Notification.findByIdAndUpdate(notificationId, {
          pushStatus: 'failed',
          pushError: err.message
        });
      }
      return { success: false, error: err.message };
    }
  }

  /**
   * Envoie une notification à plusieurs utilisateurs (ex: tous les agents d'une mairie).
   */
  async sendPushToUsers(userIds, { title, body, data = {} }) {
    if (!Array.isArray(userIds) || userIds.length === 0) return [];
    const results = await Promise.allSettled(
      userIds.map(id => this.sendPushToUser(id, { title, body, data }))
    );
    return results;
  }
}

module.exports = new PushNotificationService();
