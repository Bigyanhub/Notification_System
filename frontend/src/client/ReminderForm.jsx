import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Save, RotateCcw, Bell, AlertCircle, Loader2, Plus, X } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function ReminderForm({ onCancel, onSuccess, initialData = null }) {
  const { user } = useAuth();
  const isEditing = Boolean(initialData?.id);

  const [formData, setFormData] = useState({
    title: initialData?.title || '',
    description: initialData?.description || '',
    deadlineDate: initialData?.deadline_date || '',
    preferredTime: initialData?.preferred_time ? initialData.preferred_time.slice(0, 5) : '09:00',
    recurrence: initialData?.recurrence || 'none',
    leadDays: initialData?.lead_days ?? 7,
    reRemindInterval: initialData?.re_remind_interval || 'every_3_days',
    channelPush: initialData?.channel_push ?? true,
    channelEmail: initialData?.channel_email ?? false,
    channelSms: initialData?.channel_sms ?? false,
    notifyAccountHolderCopy: initialData?.notify_account_holder_copy ?? true,
    autoDeleteOnComplete: initialData?.auto_delete_on_complete ?? false,
    clientId: initialData?.client_id || '',
    categoryId: initialData?.category_id || '',
  });

  const [categories, setCategories] = useState([]);
  const [clients, setClients] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  // Inline custom category creation state
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);

  useEffect(() => {
    async function loadSelectOptions() {
      try {
        const [catRes, clientRes] = await Promise.all([
          api.get('/categories').catch(() => ({ data: { categories: [] } })),
          api.get('/clients').catch(() => ({ data: { clients: [] } })),
        ]);
        setCategories(catRes.data?.categories || []);
        setClients(clientRes.data?.clients || []);
      } catch (err) {
        console.error('Error loading form options:', err);
      }
    }
    loadSelectOptions();
  }, []);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
  };

  const handleCreateCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    setError(null);
    setCreatingCat(true);
    try {
      const res = await api.post('/categories', { name: trimmed });
      const created = res.data?.category;
      if (created) {
        setCategories((prev) => [...prev, created]);
        setFormData((prev) => ({ ...prev, categoryId: String(created.id) }));
      }
      setNewCategoryName('');
      setAddingCategory(false);
    } catch (err) {
      setError(err.message || 'Failed to create category.');
    } finally {
      setCreatingCat(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!formData.title.trim()) {
      setError('Please provide a reminder title.');
      return;
    }
    if (!formData.deadlineDate) {
      setError('Please select a deadline date.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: formData.title.trim(),
        description: formData.description.trim() || null,
        deadlineDate: formData.deadlineDate,
        preferredTime: `${formData.preferredTime}:00`.slice(0, 8),
        recurrence: formData.recurrence,
        leadDays: Number(formData.leadDays) || 0,
        reRemindInterval: formData.reRemindInterval,
        channelPush: Boolean(formData.channelPush),
        channelEmail: Boolean(formData.channelEmail),
        channelSms: Boolean(formData.channelSms),
        notifyAccountHolderCopy: Boolean(formData.notifyAccountHolderCopy),
        autoDeleteOnComplete: Boolean(formData.autoDeleteOnComplete),
        clientId: formData.clientId ? Number(formData.clientId) : null,
        categoryId: formData.categoryId ? Number(formData.categoryId) : null,
      };

      let result;
      if (isEditing) {
        result = await api.put(`/reminders/${initialData.id}`, payload);
      } else {
        result = await api.post('/reminders', payload);
      }

      if (onSuccess) {
        onSuccess(result.data?.reminder);
      }
    } catch (err) {
      setError(err.message || 'Failed to save reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-100">
        <div>
          <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center gap-2">
            <Bell className="w-5 h-5 text-indigo-600" />
            {isEditing ? 'Edit Reminder Schedule' : 'Create New Reminder'}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Configure deadline timing, lead day alerts, repeat recurrence, and multi-channel delivery.
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer w-full sm:w-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Back to List
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm">
        {/* Title and Category */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Reminder Title <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              name="title"
              value={formData.title}
              onChange={handleChange}
              placeholder="e.g. Vehicle Bluebook Renewal, Tax Filing"
              required
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-white"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block font-medium text-slate-700">Category</label>
              <button
                type="button"
                onClick={() => setAddingCategory(!addingCategory)}
                className="text-xs text-indigo-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                {addingCategory ? (
                  <>
                    <X className="w-3 h-3" /> Cancel
                  </>
                ) : (
                  <>
                    <Plus className="w-3 h-3" /> New Category
                  </>
                )}
              </button>
            </div>

            {addingCategory ? (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Custom category name..."
                  className="flex-1 px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                />
                <button
                  type="button"
                  disabled={creatingCat || !newCategoryName.trim()}
                  onClick={handleCreateCategory}
                  className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {creatingCat ? '...' : 'Add'}
                </button>
              </div>
            ) : (
              <select
                name="categoryId"
                value={formData.categoryId}
                onChange={handleChange}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
              >
                <option value="">-- No Category --</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.is_system ? '(Preset)' : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Client Assignment */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block font-medium text-slate-700">
                Assign Client Contact (Optional)
              </label>
              <Link to="/clients" className="text-xs text-indigo-600 hover:underline">
                Manage Clients →
              </Link>
            </div>
            <select
              name="clientId"
              value={formData.clientId}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            >
              <option value="">Personal Reminder (Self)</option>
              {clients.map((cl) => (
                <option key={cl.id} value={cl.id}>
                  {cl.full_name} ({cl.email || cl.phone || 'Contact'})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Description / Notes</label>
            <input
              type="text"
              name="description"
              value={formData.description}
              onChange={handleChange}
              placeholder="Optional notes or reference numbers"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-white"
            />
          </div>
        </div>

        {/* Dates and Times */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Deadline Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              name="deadlineDate"
              value={formData.deadlineDate}
              onChange={handleChange}
              required
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-white"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Preferred Dispatch Time</label>
            <input
              type="time"
              name="preferredTime"
              value={formData.preferredTime}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-white"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-1">
            <label className="block font-medium text-slate-700 mb-1">Recurrence Cycle</label>
            <select
              name="recurrence"
              value={formData.recurrence}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            >
              <option value="none">One-Time (No Repeat)</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>
        </div>

        {/* Lead Days and Interval */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Lead Days Before Deadline
            </label>
            <input
              type="number"
              name="leadDays"
              min="0"
              max="365"
              value={formData.leadDays}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-white"
            />
            <p className="text-[11px] text-slate-400 mt-1">
              Initial alert fires {formData.leadDays || 0} days prior to deadline.
            </p>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Re-remind Interval</label>
            <select
              name="reRemindInterval"
              value={formData.reRemindInterval}
              onChange={handleChange}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            >
              <option value="every_3_days">Every 3 Days (Standard)</option>
              <option value="daily">Daily</option>
              <option value="every_2_days">Every 2 Days</option>
              <option value="weekly">Weekly</option>
              <option value="none">None (Only on deadline)</option>
            </select>
          </div>
        </div>

        {/* Delivery Channels */}
        <div className="pt-3 border-t border-slate-100 space-y-2">
          <label className="block font-medium text-slate-700">Delivery Channels</label>
          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                name="channelPush"
                checked={formData.channelPush}
                onChange={handleChange}
                className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
              />
              <span>Browser Web Push (Default)</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                name="channelEmail"
                checked={formData.channelEmail}
                onChange={handleChange}
                className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
              />
              <span>
                Email Notification
                {user && !user.is_email_channel_enabled && (
                  <span className="ml-1 text-[11px] text-amber-600">(Admin approval needed)</span>
                )}
              </span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                name="channelSms"
                checked={formData.channelSms}
                onChange={handleChange}
                className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
              />
              <span>
                SMS Alert
                {user && !user.is_sms_channel_enabled && (
                  <span className="ml-1 text-[11px] text-amber-600">(Admin approval needed)</span>
                )}
              </span>
            </label>
          </div>
        </div>

        {/* Options */}
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              name="notifyAccountHolderCopy"
              checked={formData.notifyAccountHolderCopy}
              onChange={handleChange}
              className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
            />
            <span>Send account holder copy notification</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              name="autoDeleteOnComplete"
              checked={formData.autoDeleteOnComplete}
              onChange={handleChange}
              className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
            />
            <span>Auto-delete when completed (one-time reminders only)</span>
          </label>
        </div>

        <div className="flex justify-end pt-4">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg transition cursor-pointer w-full sm:w-auto shadow-xs disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                {isEditing ? 'Update Reminder' : 'Save Reminder'}
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
