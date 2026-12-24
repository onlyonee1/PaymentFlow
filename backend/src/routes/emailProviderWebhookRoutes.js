'use strict';

/**
 * @global-route SECURITY_REVIEWED
 * Reason: Inbound webhook callbacks from third-party email providers (e.g.
 * SendGrid, Mailgun). Requests are authenticated via HMAC signature verification
 * inside the controller. No school-scoped tenant data is read or returned;
 * handlers update delivery-status records only.
 */

const express = require('express');
const router = express.Router();
const { handleEmailProviderWebhook } = require('../controllers/emailProviderWebhookController');
const { validateInboundWebhook } = require('../middleware/validateInboundWebhook');
const config = require('../config');

const secret = config.EMAIL_PROVIDER_WEBHOOK_SECRET;
router.post('/callback', validateInboundWebhook(secret), handleEmailProviderWebhook);

module.exports = router;
