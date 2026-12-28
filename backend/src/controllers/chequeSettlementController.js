import ChequeSettlementModel from '../models/chequeSettlementModel.js';
import PaymentModel from '../models/paymentModel.js';
import { indiaToday } from '../models/deliveryCollectionModel.js';

const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const isId = (value) => Number.isSafeInteger(value) && value > 0;

// Default today. Like other payments, only Admin may choose an earlier date.
function readDate(req, value, label) {
    const today = indiaToday();
    const date = value || today;
    if (!isDate(date)) return { error: `Enter a valid ${label} date.` };
    if (date > today) return { error: `The ${label} date cannot be in the future.` };
    if (date < today && req.user?.role !== 'admin') return { error: `Only Admin can use an earlier ${label} date.` };
    return { date };
}

function sendError(res, error, message) {
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    console.error(message, error);
    return res.status(500).json({ error: message });
}

export const listCheques = async (req, res) => {
    const status = String(req.query.status || 'pending');
    const { fromDate = '', toDate = '' } = req.query;
    if (!['pending', 'settled', 'bounced'].includes(status)) return res.status(400).json({ error: 'Invalid cheque status.' });
    if ((fromDate && !isDate(fromDate)) || (toDate && !isDate(toDate)) || (fromDate && toDate && fromDate > toDate)) {
        return res.status(400).json({ error: 'Enter a valid date range.' });
    }
    try {
        return res.json(await ChequeSettlementModel.list({ status, search: String(req.query.search || '').trim(), fromDate, toDate }));
    } catch (error) {
        return sendError(res, error, 'Unable to load cheques.');
    }
};

export const settleCheque = async (req, res) => {
    const id = Number(req.params.id);
    if (!isId(id)) return res.status(400).json({ error: 'Invalid cheque.' });
    const { date, error: dateError } = readDate(req, req.body?.settledDate, 'settlement');
    if (dateError) return res.status(400).json({ error: dateError });
    try {
        await ChequeSettlementModel.settle(id, date);
        return res.json({ message: 'Cheque settled. The payment is now in Collection and Update Payment.' });
    } catch (error) {
        return sendError(res, error, 'Unable to settle the cheque.');
    }
};

export const bounceCheque = async (req, res) => {
    const id = req.params.id ? Number(req.params.id) : null;
    const paymentId = req.params.paymentId ? Number(req.params.paymentId) : null;
    if (!isId(id ?? paymentId)) return res.status(400).json({ error: 'Invalid cheque.' });
    const { date, error: dateError } = readDate(req, req.body?.bouncedDate, 'bounce');
    if (dateError) return res.status(400).json({ error: dateError });
    const reason = String(req.body?.reason || '').trim();
    if (!reason || reason.length > 255) return res.status(400).json({ error: 'Enter the bounce reason (up to 255 characters).' });
    const rawCharge = req.body?.charge;
    const charge = rawCharge === '' || rawCharge == null ? 0 : Number(rawCharge);
    if (!Number.isFinite(charge) || charge < 0 || charge > 100000 || Math.abs(charge * 100 - Math.round(charge * 100)) > 0.000001) {
        return res.status(400).json({ error: 'Enter a valid bank charge, or leave it empty.' });
    }
    try {
        await ChequeSettlementModel.bounce({ id, paymentId }, { bouncedDate: date, reason, charge });
        return res.json({
            message: charge > 0
                ? `Cheque marked bounced. Bank charge of ₹${charge.toFixed(2)} added to the outlet's credit.`
                : "Cheque marked bounced. The amount stays on the outlet's credit.",
        });
    } catch (error) {
        return sendError(res, error, 'Unable to mark the cheque bounced.');
    }
};

export const deletePendingCheque = async (req, res) => {
    const id = Number(req.params.id);
    if (!isId(id)) return res.status(400).json({ error: 'Invalid cheque.' });
    try {
        const { saleId } = await ChequeSettlementModel.removePending(id);
        return res.json({ message: 'Pending cheque deleted.', ...await PaymentModel.buildPaymentResponse(saleId) });
    } catch (error) {
        return sendError(res, error, 'Unable to delete the cheque.');
    }
};
