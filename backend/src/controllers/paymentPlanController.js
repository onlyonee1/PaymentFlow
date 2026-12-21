'use strict';

/**
 * Payment Plan Controller (#622)
 *
 * Manages payment plan lifecycle:
 *   POST   /:studentId                        — create a plan with instalment records + due dates
 *   GET    /:studentId                        — fetch the active plan
 *   PATCH  /:studentId/installment/:idx       — apply a payment (full or partial) to an instalment
 *   DELETE /:studentId                        — cancel the plan
 *
 * Partial payments: a payment that is less than the instalment amount reduces
 * the outstanding balance (paidAmount) without marking the instalment as paid.
 * Only when paidAmount reaches the full instalment amount is paid set to true.
 */

const PaymentPlan = require('../models/paymentPlanModel');
const Student     = require('../models/studentModel');
const { logAudit } = require('../services/auditService');
const Decimal = require('decimal.js');
const { validateDecimalAmount } = require('../utils/decimalPrecision');

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Compute due dates for each instalment when the caller supplies an
 * intervalDays + startDate instead of explicit dueDate values.
 *
 * @param {Array}  instalments  - raw instalment objects from req.body
 * @param {string} [startDate]  - ISO date for the first instalment (default: now)
 * @param {number} [intervalDays] - days between instalments (default: 30)
 * @returns {Array} instalments with dueDate resolved
 */
function resolveInstalmentDueDates(instalments, startDate, intervalDays, frequencyOrOptions) {
  const options = frequencyOrOptions && typeof frequencyOrOptions === 'object'
    ? frequencyOrOptions
    : { frequency: frequencyOrOptions };
  const frequency = options.frequency !== undefined
    ? options.frequency
    : intervalDays === 'monthly' ? 'monthly' : null;
  const base = startDate ? new Date(startDate) : new Date();
  if (Number.isNaN(base.getTime())) {
    throw new TypeError('Invalid startDate');
  }

  const interval = Number(options.intervalDays ?? intervalDays) || 30;
  if (!Number.isFinite(interval) || interval < 1) {
    throw new RangeError('intervalDays must be a positive number');
  }

  const normalizedFrequency = typeof frequency === 'string'
    ? frequency.toLowerCase()
    : frequency;
  if (normalizedFrequency !== null &&
      normalizedFrequency !== undefined &&
      !['monthly', 'weekly', 'daily'].includes(normalizedFrequency) &&
      typeof normalizedFrequency !== 'number') {
    throw new RangeError('Unsupported payment plan frequency');
  }

  const fixedInterval = normalizedFrequency === 'weekly'
    ? 7
    : normalizedFrequency === 'daily'
      ? 1
      : typeof normalizedFrequency === 'number'
        ? normalizedFrequency
        : interval;

  if (typeof fixedInterval === 'number' && (!Number.isFinite(fixedInterval) || fixedInterval < 1)) {
    throw new RangeError('frequency must be a positive number of days');
  }

  const addMonthly = (index) => {
    const targetMonth = base.getUTCMonth() + index;
    const targetYear = base.getUTCFullYear() + Math.floor(targetMonth / 12);
    const normalizedMonth = ((targetMonth % 12) + 12) % 12;
    const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate();
    const day = Math.min(base.getUTCDate(), lastDay);
    return new Date(Date.UTC(
      targetYear,
      normalizedMonth,
      day,
      base.getUTCHours(),
      base.getUTCMinutes(),
      base.getUTCSeconds(),
      base.getUTCMilliseconds(),
    ));
  };

  return instalments.map((inst, i) => {
    if (inst.dueDate) {
      const dueDate = new Date(inst.dueDate);
      if (Number.isNaN(dueDate.getTime())) {
        throw new TypeError('Invalid installment dueDate');
      }
      return { ...inst, dueDate };
    }
    const due = normalizedFrequency === 'monthly'
      ? addMonthly(i)
      : new Date(base.getTime() + i * fixedInterval * 86400000);
    return { ...inst, dueDate: due, anchorDate: new Date(base) };
  });
}

// ── Controllers ───────────────────────────────────────────────────────────────

async function createPaymentPlan(req, res, next) {
  try {
    const { schoolId } = req;
    const { studentId } = req.params;
    const { installments, startDate, intervalDays, frequency } = req.body;

    if (!Array.isArray(installments) || installments.length === 0) {
      return res.status(400).json({ error: 'At least one installment is required', code: 'VALIDATION_ERROR' });
    }

    const normalizedInstallments = [];
    for (let index = 0; index < installments.length; index++) {
      const amount = validateDecimalAmount(installments[index]?.amount, { minValue: 0.01 });
      if (!amount.ok) {
        return res.status(400).json({
          error: `Installment ${index + 1}: ${amount.error}`,
          code: amount.code,
          field: `installments.${index}.amount`,
        });
      }
      normalizedInstallments.push({ ...installments[index], amount: amount.value });
    }

    const student = await Student.findOne({ schoolId, studentId });
    if (!student) {
      return res.status(404).json({ error: 'Student not found', code: 'NOT_FOUND' });
    }

    const totalAmount = normalizedInstallments.reduce((sum, installment) => sum.plus(installment.amount), new Decimal(0));

    let resolvedInstallments;
    try {
      resolvedInstallments = resolveInstalmentDueDates(
        normalizedInstallments,
        startDate,
        intervalDays,
        frequency,
      );
    } catch (err) {
      return res.status(400).json({
        error: err.message,
        code: 'VALIDATION_ERROR',
      });
    }

    const normalizedFrequency = typeof frequency === 'string' ? frequency.toLowerCase() : frequency;
    const scheduleFrequency = frequency || (intervalDays ? `days:${intervalDays}` : 'days:30');
    const schedulePolicy = normalizedFrequency === 'monthly' ? 'clamp-to-month' : 'fixed-days';
    const plan = await PaymentPlan.create({
      schoolId,
      studentId,
      totalAmount: totalAmount.toNumber(),
      scheduleAnchorDate: startDate ? new Date(startDate) : null,
      scheduleFrequency,
      schedulePolicy,
      installments: resolvedInstallments.map(inst => ({
        amount: inst.amount.toNumber(),
        dueDate: inst.dueDate,
        anchorDate: inst.anchorDate || null,
        paid: false,
        paidAmount: 0,
      })),
    });

    if (req.auditContext) {
      await logAudit({
        schoolId,
        action: 'payment_plan_create',
        performedBy: req.auditContext.performedBy,
        targetId: studentId,
        targetType: 'payment_plan',
        details: { totalAmount: totalAmount.toString(), installmentCount: installments.length },
        result: 'success',
        ipAddress: req.auditContext.ipAddress,
        userAgent: req.auditContext.userAgent,
      });
    }

    res.status(201).json(plan);
  } catch (err) {
    next(err);
  }
}

async function getPaymentPlan(req, res, next) {
  try {
    const { schoolId } = req;
    const { studentId } = req.params;

    const plan = await PaymentPlan.findOne({ schoolId, studentId, deletedAt: null });
    if (!plan) {
      return res.status(404).json({ error: 'Payment plan not found', code: 'NOT_FOUND' });
    }

    res.json(plan);
  } catch (err) {
    next(err);
  }
}

/**
 * PATCH /:studentId/installment/:installmentIndex
 *
 * Apply a payment amount to a specific instalment.
 *
 * - Full payment (paidAmount >= instalment.amount): marks instalment paid.
 * - Partial payment (paidAmount < instalment.amount): accumulates paidAmount,
 *   leaves paid: false, records the outstanding balance implicitly via
 *   (amount - paidAmount).
 *
 * When `paid: true` is sent explicitly it overrides the partial-payment logic
 * and closes the instalment regardless of paidAmount (admin override).
 */
async function updateInstallmentStatus(req, res, next) {
  try {
    const { schoolId } = req;
    const { studentId, installmentIndex } = req.params;
    const { paid, paidAmount } = req.body;

    const plan = await PaymentPlan.findOne({ schoolId, studentId, deletedAt: null });
    if (!plan) {
      return res.status(404).json({ error: 'Payment plan not found', code: 'NOT_FOUND' });
    }

    const idx = Number(installmentIndex);
    if (isNaN(idx) || idx < 0 || idx >= plan.installments.length) {
      return res.status(400).json({ error: 'Invalid installment index', code: 'VALIDATION_ERROR' });
    }

    const installment = plan.installments[installmentIndex];
    const normalizedAmount = validateDecimalAmount(paidAmount ?? installment.amount, { currency: 'XLM', minValue: 0 });
    if (!normalizedAmount.ok) {
      return res.status(400).json({ error: normalizedAmount.error, code: normalizedAmount.code, field: 'paidAmount' });
    }
    installment.paid = paid;
    installment.paidAmount = normalizedAmount.value.toNumber();
    if (paid) {
      installment.paidAt = new Date();
    }

    if (installment.paid && !installment.paidAt) {
      installment.paidAt = new Date();
    }

    // Auto-complete the plan when every instalment is paid.
    const allPaid = plan.installments.every((i) => i.paid);
    if (allPaid) plan.status = 'completed';

    await plan.save();

    if (req.auditContext) {
      await logAudit({
        schoolId,
        action: 'installment_update',
        performedBy: req.auditContext.performedBy,
        targetId: studentId,
        targetType: 'payment_plan',
        details: {
          installmentIndex: idx,
          paid: installment.paid,
          paidAmount: installment.paidAmount,
          outstandingBalance: Math.max(0, installment.amount - installment.paidAmount),
        },
        result: 'success',
        ipAddress: req.auditContext.ipAddress,
        userAgent: req.auditContext.userAgent,
      });
    }

    res.json(plan);
  } catch (err) {
    next(err);
  }
}

async function cancelPaymentPlan(req, res, next) {
  try {
    const { schoolId } = req;
    const { studentId } = req.params;

    const plan = await PaymentPlan.findOne({ schoolId, studentId, deletedAt: null });
    if (!plan) {
      return res.status(404).json({ error: 'Payment plan not found', code: 'NOT_FOUND' });
    }

    plan.status    = 'cancelled';
    plan.deletedAt = new Date();
    await plan.save();

    if (req.auditContext) {
      await logAudit({
        schoolId,
        action: 'payment_plan_cancel',
        performedBy: req.auditContext.performedBy,
        targetId: studentId,
        targetType: 'payment_plan',
        details: {},
        result: 'success',
        ipAddress: req.auditContext.ipAddress,
        userAgent: req.auditContext.userAgent,
      });
    }

    res.json({ message: 'Payment plan cancelled' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createPaymentPlan,
  getPaymentPlan,
  updateInstallmentStatus,
  cancelPaymentPlan,
  // exported for tests
  resolveInstalmentDueDates,
};
