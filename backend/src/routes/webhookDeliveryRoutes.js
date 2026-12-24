'use strict';

/**
 * @jwt-tenant-scoped
 * Tenant isolation is enforced via requireSchoolAuth() — a school-scoped JWT
 * check that extracts schoolId from the token. The controller uses that
 * schoolId as the query filter. resolveSchool is not used because these
 * endpoints do not need to look up the school record from the database.
 */

const express = require('express');
const { validateQuery } = require('../middleware/validateQuery');
const queries = require('../middleware/schemas/routeQuerySchemas');
const router = express.Router();
const { listDeliveries, replayDelivery } = require('../controllers/webhookEndpointsController');
const { requireSchoolAuth } = require('../middleware/auth');
const { auditContext } = require('../middleware/auditContext');

// All routes require a valid school-scoped JWT
router.use(requireSchoolAuth());

// GET  /api/webhook-deliveries?endpointId=&event=&success=&cursor=&limit=
router.get('/', listDeliveries);

// POST /api/webhook-deliveries/:id/replay
router.post('/:id/replay', auditContext, replayDelivery);

module.exports = router;
