import StaffHandoverModel from '../models/staffHandoverModel.js';
import { resolveCurrentActor } from '../utils/requestContext.js';

// Employee handover (admin): a leaving employee's outlets, open credit, beats and companies go
// to a new employee. See StaffHandoverModel.

const parseId = (value) => {
    const id = Number.parseInt(value, 10);
    return Number.isInteger(id) && id > 0 ? id : null;
};

const isIsoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))
    && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime());

const todayIst = () => new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

const ERRORS = {
    SAME_STAFF: [400, 'Choose a different employee to hand over to.'],
    FROM_NOT_FOUND: [404, 'The leaving employee was not found.'],
    TO_NOT_FOUND: [404, 'The new employee was not found.'],
    TO_INACTIVE: [400, 'The new employee is inactive. Activate them first.'],
    NOTHING_TO_MOVE: [400, 'This employee has no outlets or beat areas to hand over.'],
};

export const previewHandover = async (req, res) => {
    try {
        const staffId = parseId(req.params.id);
        if (!staffId) return res.status(400).json({ error: 'Invalid employee.' });
        const preview = await StaffHandoverModel.preview(staffId);
        if (!preview) return res.status(404).json({ error: 'Employee not found.' });
        return res.status(200).json(preview);
    } catch (error) {
        console.error('Error previewing staff handover:', error);
        return res.status(500).json({ error: 'Unable to load the handover details.' });
    }
};

export const createHandover = async (req, res) => {
    try {
        const fromStaffId = parseId(req.params.id);
        const toStaffId = parseId(req.body?.toStaffId);
        const handoverDate = String(req.body?.handoverDate || '').trim() || todayIst();
        if (!fromStaffId) return res.status(400).json({ error: 'Invalid employee.' });
        if (!toStaffId) return res.status(400).json({ error: 'Choose the new employee.' });
        if (!isIsoDate(handoverDate)) return res.status(400).json({ error: 'Choose a valid handover date.' });
        if (handoverDate > todayIst()) return res.status(400).json({ error: 'The handover date cannot be in the future.' });

        const actor = await resolveCurrentActor().catch(() => ({}));
        const result = await StaffHandoverModel.handover({
            fromStaffId,
            toStaffId,
            handoverDate,
            deactivateFrom: req.body?.deactivateFrom !== false,
            moveTakenBills: req.body?.moveTakenBills !== false,
            remarks: String(req.body?.remarks || '').trim().slice(0, 1000),
            actor: {
                role: req.user?.role || null,
                id: req.user?.id || null,
                name: req.user?.role === 'admin' ? 'Admin' : (actor?.name || null),
            },
        });
        return res.status(201).json({
            message: `${result.outlet_count} outlets handed over from ${result.from_staff_name} to ${result.to_staff_name}.`,
            handover: result,
        });
    } catch (error) {
        const known = ERRORS[error.message];
        if (known) return res.status(known[0]).json({ error: known[1] });
        console.error('Error creating staff handover:', error);
        return res.status(500).json({ error: 'Unable to hand over the employee.' });
    }
};

export const listHandovers = async (req, res) => {
    try {
        return res.status(200).json(await StaffHandoverModel.list(req.query.limit));
    } catch (error) {
        console.error('Error listing staff handovers:', error);
        return res.status(500).json({ error: 'Unable to load handovers.' });
    }
};

export const listResigned = async (req, res) => {
    try {
        return res.status(200).json(await StaffHandoverModel.listResigned());
    } catch (error) {
        console.error('Error listing resigned staff:', error);
        return res.status(500).json({ error: 'Unable to load resigned employees.' });
    }
};
