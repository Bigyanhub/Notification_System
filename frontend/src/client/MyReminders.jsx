import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  BellRing,
  Search,
  CheckCircle2,
  Clock,
  Trash2,
  Edit2,
  PauseCircle,
  PlayCircle,
  Smartphone,
  Mail,
  MessageSquare,
  AlertCircle,
  Loader2,
  LogIn,
} from 'lucide-react';
import ReminderForm from './ReminderForm';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function MyReminders() {
  const { isAuthenticated } = useAuth();
  const [reminders, setReminders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingReminder, setEditingReminder] = useState(null);
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [actionError, setActionError] = useState(null);

  const fetchReminders = useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setActionError(null);

      const params = new URLSearchParams();
      if (filterStatus !== 'all') params.append('status', filterStatus);
      if (searchQuery.trim()) params.append('search', searchQuery.trim());

      const url = `/reminders${params.toString() ? `?${params.toString()}` : ''}`;
      const res = await api.get(url);
      setReminders(res.data?.reminders || []);
    } catch (err) {
      console.error('Failed to load reminders:', err);
      setActionError(err.message || 'Failed to load reminders');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, filterStatus, searchQuery]);

  useEffect(() => {
    fetchReminders();
  }, [fetchReminders]);

  const handleStatusAction = async (id, action, days = 1) => {
    try {
      setActionError(null);
      await api.patch(`/reminders/${id}/status`, { action, days });
      await fetchReminders();
    } catch (err) {
      setActionError(err.message || `Failed to ${action} reminder`);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this reminder?')) return;
    try {
      setActionError(null);
      await api.delete(`/reminders/${id}`);
      setReminders((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setActionError(err.message || 'Failed to delete reminder');
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'active':
        return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">Active</span>;
      case 'scheduled':
        return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">Scheduled</span>;
      case 'due_today':
        return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800 animate-pulse">Due Today</span>;
      case 'overdue':
        return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800">Overdue</span>;
      case 'completed':
        return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">Completed</span>;
      case 'disabled':
        return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-200 text-slate-500">Disabled</span>;
      default:
        return <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">{status}</span>;
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 sm:p-12 text-center shadow-sm max-w-lg mx-auto">
        <BellRing className="w-10 h-10 text-indigo-500 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-slate-800">Sign In Required</h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1 mb-5">
          Sign in to create, schedule, snooze, and manage your deadline reminders.
        </p>
        <Link
          to="/account"
          className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium rounded-lg transition"
        >
          <LogIn className="w-4 h-4" />
          Go to Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-800">My Reminders</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Track personal deadlines, client notices, recurrence schedules, and active alerts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditingReminder(null);
            setShowForm(!showForm);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium rounded-lg transition cursor-pointer w-full sm:w-auto shrink-0 shadow-xs"
        >
          <Plus className="w-4 h-4" />
          {showForm ? 'Hide Form' : 'New Reminder'}
        </button>
      </div>

      {actionError && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Inline Form */}
      {showForm && (
        <ReminderForm
          initialData={editingReminder}
          onCancel={() => {
            setShowForm(false);
            setEditingReminder(null);
          }}
          onSuccess={() => {
            setShowForm(false);
            setEditingReminder(null);
            fetchReminders();
          }}
        />
      )}

      {/* Search and Status Filters */}
      <div className="flex flex-col sm:flex-row gap-3 justify-between bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="relative flex-1 w-full sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search reminders by title or notes..."
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 bg-white"
          />
        </div>

        <div className="flex flex-wrap gap-1.5 shrink-0 overflow-x-auto">
          {[
            { id: 'all', label: 'All' },
            { id: 'active', label: 'Active' },
            { id: 'scheduled', label: 'Scheduled' },
            { id: 'due_today', label: 'Due Today' },
            { id: 'overdue', label: 'Overdue' },
            { id: 'completed', label: 'Completed' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilterStatus(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition cursor-pointer ${
                filterStatus === item.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Reminders Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[950px] text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 tracking-wider">
                <th className="py-3 px-4">Title & Category</th>
                <th className="py-3 px-4">Recipient</th>
                <th className="py-3 px-4">Deadline</th>
                <th className="py-3 px-4">Next Alert</th>
                <th className="py-3 px-4">Recurrence & Interval</th>
                <th className="py-3 px-4">Channels</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-500">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-600" />
                    <span>Loading reminders...</span>
                  </td>
                </tr>
              ) : reminders.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 sm:py-16 text-center">
                    <BellRing className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-600">No reminders found</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Click "New Reminder" to create your first deadline reminder.
                    </p>
                  </td>
                </tr>
              ) : (
                reminders.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/75 transition">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{r.title}</div>
                      <div className="text-xs text-slate-400 flex items-center gap-1.5 mt-0.5">
                        {r.category_name ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px]">
                            {r.category_name}
                          </span>
                        ) : (
                          <span>General</span>
                        )}
                        {r.description && <span className="truncate max-w-[200px]">— {r.description}</span>}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      {r.client_name ? (
                        <div>
                          <div className="font-medium text-slate-800">{r.client_name}</div>
                          <div className="text-[11px] text-slate-400">{r.client_email || r.client_phone}</div>
                        </div>
                      ) : (
                        <span className="text-slate-500 font-medium">Personal (Self)</span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800">{r.deadline_date}</div>
                      <div className="text-[11px] text-slate-400">at {r.preferred_time?.slice(0, 5) || '09:00'}</div>
                    </td>

                    <td className="py-3 px-4">
                      {r.next_reminder_date ? (
                        <div>
                          <span className="font-semibold text-indigo-600">{r.next_reminder_date}</span>
                          <div className="text-[11px] text-slate-400">lead: {r.lead_days}d</div>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic">None</span>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      <div className="capitalize font-medium text-slate-700">{r.recurrence}</div>
                      <div className="text-[11px] text-slate-400">{r.re_remind_interval.replace(/_/g, ' ')}</div>
                    </td>

                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        {r.channel_push && <Smartphone className="w-4 h-4 text-emerald-600" title="Push Active" />}
                        {r.channel_email && <Mail className="w-4 h-4 text-indigo-600" title="Email Active" />}
                        {r.channel_sms && <MessageSquare className="w-4 h-4 text-amber-600" title="SMS Active" />}
                      </div>
                    </td>

                    <td className="py-3 px-4">{getStatusBadge(r.status)}</td>

                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        {/* Complete button */}
                        {r.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => handleStatusAction(r.id, 'complete')}
                            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-md transition cursor-pointer"
                            title="Mark as Complete"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        )}

                        {/* Snooze button (1 day) */}
                        {r.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => handleStatusAction(r.id, 'snooze', 1)}
                            className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-md transition cursor-pointer"
                            title="Snooze 1 Day"
                          >
                            <Clock className="w-4 h-4" />
                          </button>
                        )}

                        {/* Toggle Disable / Enable */}
                        {r.status === 'disabled' ? (
                          <button
                            type="button"
                            onClick={() => handleStatusAction(r.id, 'enable')}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-md transition cursor-pointer"
                            title="Enable Reminder"
                          >
                            <PlayCircle className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleStatusAction(r.id, 'disable')}
                            className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-md transition cursor-pointer"
                            title="Disable Reminder"
                          >
                            <PauseCircle className="w-4 h-4" />
                          </button>
                        )}

                        {/* Edit button */}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReminder(r);
                            setShowForm(true);
                          }}
                          className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-md transition cursor-pointer"
                          title="Edit"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>

                        {/* Delete button */}
                        <button
                          type="button"
                          onClick={() => handleDelete(r.id)}
                          className="p-1.5 text-red-500 hover:bg-red-50 rounded-md transition cursor-pointer"
                          title="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
