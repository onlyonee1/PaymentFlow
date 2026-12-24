'use strict';

/**
 * @global-route SECURITY_REVIEWED
 * Reason: School management endpoints — creation, listing, settings, and
 * rotation of credentials. Public GET / and GET /:schoolId return only
 * non-sensitive public school metadata (name, slug, active status).
 * All write operations require requireAdminAuth (platform-admin JWT).
 */

const express = require('express');
const { validateQuery } = require('../middleware/validateQuery');
const queries = require('../middleware/schemas/routeQuerySchemas');
const router = express.Router();
const { requireVersion } = require('../middleware/optimisticLock');
const {
  createSchool,
  getAllSchools,
  getSchool,
  getOnboardingProgress,
  updateOnboardingProgress,
  updateSchool,
  rotateStellarAddress,
  rotateWebhookSecret,
  deactivateSchool,
  deactivateSchoolEndpoint,
  activateSchool,
  registerWebhook,
  getSchoolSettings,
  updateSchoolSettings,
  clearSchoolSetting,
} = require('../controllers/schoolController');
const { requireAdminAuth, requireSchoolAuth } = require('../middleware/auth');
const { auditContext } = require('../middleware/auditContext');

// Public read endpoints

/**
 * @swagger
 * /api/schools:
 *   get:
 *     summary: List all schools
 *     operationId: getAllSchools
 *     tags:
 *       - Schools
 *     responses:
 *       200:
 *         description: List of schools
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/School'
 *   post:
 *     summary: Create a new school
 *     operationId: createSchool
 *     tags:
 *       - Schools
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - stellarAddress
 *             properties:
 *               name:
 *                 type: string
 *               slug:
 *                 type: string
 *               stellarAddress:
 *                 type: string
 *               network:
 *                 type: string
 *                 enum: [testnet, mainnet]
 *     responses:
 *       201:
 *         description: School created
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/School'
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 *       409:
 *         description: School slug already exists
 */

/**
 * @swagger
 * /api/schools/{schoolSlug}:
 *   get:
 *     summary: Get a school by slug
 *     operationId: getSchool
 *     tags:
 *       - Schools
 *     parameters:
 *       - in: path
 *         name: schoolSlug
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: School record
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/School'
 *       404:
 *         description: School not found
 *   patch:
 *     summary: Update a school
 *     operationId: updateSchool
 *     tags:
 *       - Schools
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: schoolSlug
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               webhookUrl:
 *                 type: string
 *                 format: uri
 *     responses:
 *       200:
 *         description: Updated school record
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: School not found
 *   delete:
 *     summary: Deactivate a school
 *     operationId: deactivateSchool
 *     tags:
 *       - Schools
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: schoolSlug
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: School deactivated
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: School not found
 */

/**
 * @swagger
 * /api/schools/{schoolSlug}/settings:
 *   get:
 *     summary: Get per-school settings overrides
 *     operationId: getSchoolSettings
 *     tags:
 *       - Schools
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: schoolSlug
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: School settings
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: School not found
 *   patch:
 *     summary: Update per-school settings overrides
 *     operationId: updateSchoolSettings
 *     tags:
 *       - Schools
 *     security:
 *       - BearerAuth: []
 *     parameters:
 *       - in: path
 *         name: schoolSlug
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Settings updated
 *       401:
 *         description: Unauthorized
 */
/**
 * @swagger
 * /api/schools/me/onboarding:
 *   get:
 *     summary: Get the authenticated school's onboarding progress
 *     operationId: getOnboardingProgress
 *     tags:
 *       - Schools
 *     security:
 *       - BearerAuth: []
 *     responses:
 *       200:
 *         description: Saved onboarding progress
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 onboardingStep:
 *                   type: integer
 *                   minimum: 0
 *                   maximum: 4
 *                 onboardingComplete:
 *                   type: boolean
 *                 onboardingDismissed:
 *                   type: boolean
 *       401:
 *         description: Unauthorized
 *   patch:
 *     summary: Save onboarding progress for the authenticated school
 *     operationId: updateOnboardingProgress
 *     tags:
 *       - Schools
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               step:
 *                 type: integer
 *                 minimum: 1
 *                 maximum: 4
 *               dismissed:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Updated onboarding progress
 *       400:
 *         description: Invalid onboarding progress
 *       401:
 *         description: Unauthorized
 */
router.get('/',                 getAllSchools);
router.get('/me/onboarding', requireSchoolAuth(['owner']), auditContext, getOnboardingProgress);
router.patch('/me/onboarding', requireSchoolAuth(['owner']), auditContext, updateOnboardingProgress);
router.get('/:schoolSlug',        getSchool);

// Only expose the fields used by public school pages and the sitemap.
router.get('/public/directory', async (req, res, next) => {
  try {
    const School = require('../models/schoolModel');
    const schools = await School.find({ isActive: true }, 'name slug -_id').sort({ slug: 1 }).lean();
    res.json(schools);
  } catch (err) {
    next(err);
  }
});

// Admin-only write endpoints — require JWT auth
router.post('/',                requireAdminAuth, auditContext, createSchool);
router.patch('/:schoolSlug',    requireAdminAuth, auditContext, requireVersion, updateSchool);
router.delete('/:schoolSlug',     requireAdminAuth, auditContext, deactivateSchool);

// Dedicated wallet-rotation endpoint — step-up auth + mandatory reason (#1387)
router.put('/:schoolId/stellar-address', requireAdminAuth, auditContext, rotateStellarAddress);

// Dedicated webhookSecret rotation endpoint — step-up auth (#1412)
router.put('/:schoolId/webhook-secret', requireAdminAuth, auditContext, rotateWebhookSecret);

// Explicit activate / deactivate endpoints
router.patch('/:schoolSlug/deactivate', requireAdminAuth, auditContext, deactivateSchoolEndpoint);
router.patch('/:schoolSlug/activate',   requireAdminAuth, auditContext, activateSchool);

// Webhook registration — validates URL for SSRF safety before storing
router.post('/:slug/webhooks', requireAdminAuth, auditContext, registerWebhook);

// Per-school settings overrides
router.get('/:schoolSlug/settings',     requireAdminAuth, auditContext, getSchoolSettings);
router.patch('/:schoolSlug/settings',   requireAdminAuth, auditContext, updateSchoolSettings);
router.delete('/:schoolSlug/settings/:key', requireAdminAuth, auditContext, clearSchoolSetting);

module.exports = router;
