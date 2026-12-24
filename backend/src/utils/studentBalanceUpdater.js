'use strict';

/**
 * Shared utility for updating student balance fields after a successful payment.
 *
 * Used by verifyPayment, submitTransaction, and syncPaymentsForSchool to ensure
 * consistent balance computation across all payment recording paths.
 * Issue #1034: Consolidates three divergent implementations into one.
 */

const { allocateFees } = require('./feeAllocation');
const Student = require('../models/studentModel');
const Payment = require('../models/paymentModel');
const { toMoney, decimalFromMongo, classifyFeePayment } = require('./money');
const { paymentAmountDecimal } = require('./stroops');

/**
 * Update a student's balance fields (totalPaid, remainingBalance, feePaid) after
 * a successful payment is recorded.
 *
 * @param {string} schoolId - School ID
 * @param {string} studentId - Student ID
 * @param {Object} options - Optional configuration
 * @param {Object} options.session - Mongoose session for transaction (if applicable)
 * @param {boolean} options.includeFeeCategoryBreakdown - Whether to update individual fee categories
 * @returns {Promise<Object>} - Updated student object or null if not found
 */
async function updateStudentBalance(schoolId, studentId, options = {}) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const result = await writeSnapshot(schoolId, studentId, options);
    if (result !== undefined) return result;
    if (options.session?.inTransaction()) break;
    await new Promise(resolve => setTimeout(resolve, Math.min(2 ** attempt, 50)));
  }
  throw Object.assign(new Error('Student balance changed during allocation. Retry the update.'), {
    code: 'BALANCE_CONFLICT', retryable: true,
  });
}

async function writeSnapshot(schoolId, studentId, options) {
  const { session = null, includeFeeCategoryBreakdown = true, confirmedOnly = false } = options;

  // Fetch the current student record
  const student = await Student.findOne({ schoolId, studentId }).session(session);
  if (!student) {
    return null;
  }

  // Aggregate all successful, non-suspicious payments for this student.
  // Summed via $toDecimal (#1123 money-representation fix) so MongoDB adds
  // the amounts in exact Decimal128 space instead of accumulating float
  // error across every installment for the life of the account.
  const paymentAgg = await Payment.aggregate([
    {
      $match: {
        schoolId,
        studentId,
        deletedAt: null,
        status: 'SUCCESS',
        ...(confirmedOnly ? { confirmationStatus: 'confirmed' } : {}),
        isSuspicious: false,
      },
    },
    { $group: { _id: '$feeCategory', total: { $sum: paymentAmountDecimal } } },
  ]).session(session);

  const payments = paymentAgg.map(row => ({
    category: row._id, amount: decimalFromMongo(row.total).toFixed(7),
  }));
  const paymentTotal = payments.reduce((sum, row) => sum.plus(row.amount), toMoney(0));

  // Include creditAdjustments in the cumulative total (Issue #1473).
  // creditAdjustments represent manual partial-credit overrides applied by admins
  // and must be included in the expected total so they are never silently reverted
  // by subsequent reconciliation or balance update runs.
  const creditAdjustments = toMoney(student.creditAdjustments || 0);
  const cumulativeTotal = toMoney(paymentTotal.plus(creditAdjustments));
  const classification = classifyFeePayment(cumulativeTotal, student.feeAmount);

  // Compute top-level student balance
  const updateData = {
    totalPaid: classification.cumulativeTotal,
    remainingBalance: classification.remainingBalance,
    feePaid: classification.feePaid,
  };

  // If student has per-category fees, update those balances too
  if (includeFeeCategoryBreakdown && student.fees && student.fees.length > 0) {
    updateData.fees = allocateFees(student.fees, payments, creditAdjustments.toFixed(7));
  }

  // A stale writer must re-read both the student and the ledger. An absent
  // revision is version zero for students created before this field existed.
  const revision = student.balanceRevision || 0;
  const updated = await Student.findOneAndUpdate(
    { schoolId, studentId, balanceRevision: revision || { $in: [0, null] } },
    { $set: updateData, $inc: { balanceRevision: 1 } },
    { new: true, session }
  );
  return updated || undefined;
}

module.exports = {
  updateStudentBalance,
};
