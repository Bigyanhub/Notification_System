import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Bell, Repeat, Send, AlertTriangle, ArrowRight, Loader2, LogIn } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function ClientDashboard() {
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();

  const [stats, setStats] = useState({
    totalReminders: 0,
    activeReminders: 0,
    dueToday: 0,
    notificationsSent: 0,
  });
  const [upcomingReminders, setUpcomingReminders] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function loadDashboardData() {
      if (!isAuthenticated) {
        setLoading(false);
        return;
      }

      try {
        const [remRes, logRes] = await Promise.all([
          api.get('/reminders').catch(() => ({ data: { reminders: [] } })),
          api.get('/notifications/logs?limit=50').catch(() => ({ data: { logs: [] } })),
        ]);

        const reminders = remRes.data?.reminders || [];
        const logs = logRes.data?.logs || [];

        const total = reminders.length;
        const active = reminders.filter((r) => r.status === 'active' || r.status === 'scheduled').length;
        const due = reminders.filter((r) => r.status === 'due_today').length;
        const sent = logs.filter((l) => l.status === 'sent').length;

        setStats({
          totalReminders: total,
          activeReminders: active,
          dueToday: due,
          notificationsSent: sent,
        });

        // Pick upcoming 4 reminders
        setUpcomingReminders(reminders.slice(0, 4));
      } catch (err) {
        console.error('Failed to load client dashboard:', err);
      } finally {
        setLoading(false);
      }
    }

    loadDashboardData();
  }, [isAuthenticated]);

  const cards = [
    {
      label: 'Total Reminders',
      value: stats.totalReminders,
      sub: 'All schedules',
      icon: Bell,
      color: 'text-indigo-600 bg-indigo-50',
    },
    {
      label: 'Active & Scheduled',
      value: stats.activeReminders,
      sub: 'Pending triggers',
      icon: Repeat,
      color: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: 'Due Today',
      value: stats.dueToday,
      sub: 'Immediate action needed',
      icon: AlertTriangle,
      color: 'text-amber-600 bg-amber-50',
    },
    {
      label: 'Notifications Sent',
      value: stats.notificationsSent,
      sub: 'Push / SMS / Email',
      icon: Send,
      color: 'text-purple-600 bg-purple-50',
    },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      {!isAuthenticated && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-indigo-900">Sign in to view your live reminders</h3>
            <p className="text-xs text-indigo-700 mt-0.5">
              Create an account or sign in to schedule deadline alerts across Push, Email, and SMS.
            </p>
          </div>
          <Link
            to="/account"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium rounded-lg transition shrink-0"
          >
            <LogIn className="w-4 h-4" />
            Sign In / Register
          </Link>
        </div>
      )}

      <div className="bg-white p-4 sm:p-6 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-800">
            Welcome back{user?.full_name ? `, ${user.full_name}` : ''}!
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Overview of your deadline schedules, active alerts, and notification history.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/reminders')}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium rounded-lg transition cursor-pointer w-full sm:w-auto shrink-0 shadow-xs"
        >
          Manage Reminders
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {cards.map((c, idx) => {
          const Icon = c.icon;
          return (
            <div key={idx} className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs sm:text-sm font-medium text-slate-500">{c.label}</span>
                <div className={`p-2 rounded-lg shrink-0 ${c.color}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2.5 sm:mt-3 text-xl sm:text-2xl font-bold text-slate-800">
                {loading ? <Loader2 className="w-5 h-5 animate-spin text-slate-400" /> : c.value}
              </div>
              <div className="mt-1 text-[11px] sm:text-xs text-slate-400">{c.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Upcoming Reminders Preview */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h3 className="font-bold text-slate-800 text-sm sm:text-base">Upcoming Reminders</h3>
          <button
            type="button"
            onClick={() => navigate('/reminders')}
            className="text-xs text-indigo-600 hover:text-indigo-800 font-medium cursor-pointer"
          >
            View All ({stats.totalReminders}) →
          </button>
        </div>

        {loading ? (
          <div className="py-8 text-center text-slate-400 text-xs">
            <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-indigo-600" />
            Loading schedules...
          </div>
        ) : upcomingReminders.length === 0 ? (
          <div className="py-8 text-center">
            <Bell className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-medium text-slate-600">No reminders scheduled</p>
            <p className="text-xs text-slate-400 mt-1">
              Create your first reminder to receive automated push, email, and SMS notifications.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 text-xs sm:text-sm">
            {upcomingReminders.map((r) => (
              <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-800">{r.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Due: <span className="font-medium text-slate-600">{r.deadline_date}</span>
                    {r.next_reminder_date && (
                      <span className="ml-2 text-indigo-600 font-medium">
                        • Next alert: {r.next_reminder_date}
                      </span>
                    )}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700 capitalize">
                  {r.status.replace(/_/g, ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
