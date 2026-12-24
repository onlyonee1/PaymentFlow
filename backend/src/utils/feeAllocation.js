'use strict';

const { toStroops, stroopsToNumber } = require('./stellarAmount');

function compareFees(a, b) {
  const deadline = fee => fee.paymentDeadline == null ? Infinity : new Date(fee.paymentDeadline).getTime();
  const dateOrder = deadline(a) - deadline(b);
  if (dateOrder) return dateOrder;
  const id = fee => String(fee.feeId ?? fee._id ?? fee.category);
  return id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0;
}

// Rebuild from the ledger, never from a prior allocation. Keep display order
// intact. Named payments have priority, then distribute the unassigned pool.
function allocateFees(fees, payments, credit = 0) {
  let pool = toStroops(credit);
  const directed = new Map();
  for (const { category, amount } of payments) {
    const value = toStroops(amount);
    if (category == null || category === '') pool += value;
    else directed.set(category, (directed.get(category) || 0n) + value);
  }

  const result = fees.map(fee => fee.toObject ? fee.toObject() : { ...fee });
  const ordered = [...result].sort(compareFees);
  for (const fee of ordered) {
    const due = toStroops(fee.amount);
    const reserved = directed.get(fee.category) || 0n;
    fee.totalPaid = reserved < due ? reserved : due;
    directed.set(fee.category, reserved - fee.totalPaid);
  }
  // Category overpayments and payments for retired fees are available credit.
  for (const excess of directed.values()) pool += excess;
  for (const fee of ordered) {
    const due = toStroops(fee.amount);
    const balance = due - fee.totalPaid;
    const applied = pool < balance ? pool : balance;
    pool -= applied;
    fee.paid = applied === balance;
    fee.totalPaid = stroopsToNumber(fee.totalPaid + applied);
    fee.remainingBalance = stroopsToNumber(balance - applied);
  }
  return result;
}

module.exports = { allocateFees };
