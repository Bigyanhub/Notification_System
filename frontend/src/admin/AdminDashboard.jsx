import React, { useState, useEffect } from 'react';
import { Users, BellRing, MessageSquare, Mail, Smartphone, AlertTriangle, CheckCircle, Loader2 } from 'lucide-react';
import api from '../api/client';

export default function AdminDashboard() {
  const [metrics, setMetrics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    async function loadMetrics() {
      try {
        setLoading(true);
        const res = await api.get('/admin/metrics');
        setMetrics(res.data?.metrics);
      } catch (err) {
        console.error('Failed to load admin metrics:', err);
        setError(err.message || 'Failed to fetch platform metrics.');
      } finally {
        setLoading(false);
      }
    }
    loadMetrics();
  }, []);

  const stats = [
    {
      label: 'Total Accounts',
      value: metrics ? metrics.accounts.total : '--',
      sub: `${metrics?.accounts.users || 0} users, ${metrics?.accounts.clients || 0} contacts`,
      icon: Users,
    },
    {
      label: 'Active Reminders',
      value: metrics ? metrics.reminders.active : '--',
      sub: `${metrics?.reminders.total || 0} total reminders`,
      icon: BellRing,
    },
    {
      label: 'Notifications Sent',
      value: metrics ? metrics.notifications.sent : '--',
      sub: 'Successful dispatches',
      icon: CheckCircle,
    },
    {
      label: 'Delivery Failures',
      value: metrics ? metrics.notifications.failed : '--',
      sub: 'Exceeded max retries',
      icon: AlertTriangle,
    },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="bg-white p-4 sm:p-6 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-800">Admin Control Center</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            System-wide platform metrics, billing channel controls, and delivery telemetry.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {stats.map((s, idx) => {
          const Icon = s.icon;
          return (
            <div key={idx} className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs sm:text-sm font-medium text-slate-500">{s.label}</span>
                <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-2.5 sm:mt-3 text-xl sm:text-2xl font-bold text-slate-800">
                {loading ? <Loader2 className="w-5 h-5 animate-spin text-slate-400" /> : s.value}
              </div>
              <div className="mt-1 text-[11px] sm:text-xs text-slate-400">{s.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Channel Volume Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 text-xs sm:text-sm">
        <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between font-semibold text-emerald-700">
            <span className="flex items-center gap-2">
              <Smartphone className="w-4 h-4" />
              Web Push Delivery
            </span>
            <span className="text-xs bg-emerald-50 px-2 py-0.5 rounded text-emerald-800 font-bold">
              {metrics?.notifications.byChannel.push.total || 0} Total
            </span>
          </div>
          <p className="text-xs text-slate-500">Free, opt-in device push notifications.</p>
          <div className="pt-2 text-[11px] text-slate-400 border-t border-slate-100 flex justify-between">
            <span>Sent: {metrics?.notifications.byChannel.push.sent || 0}</span>
            <span>Failed: {metrics?.notifications.byChannel.push.failed || 0}</span>
          </div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between font-semibold text-indigo-700">
            <span className="flex items-center gap-2">
              <Mail className="w-4 h-4" />
              Email Channel (SMTP)
            </span>
            <span className="text-xs bg-indigo-50 px-2 py-0.5 rounded text-indigo-800 font-bold">
              {metrics?.notifications.byChannel.email.total || 0} Total
            </span>
          </div>
          <p className="text-xs text-slate-500">Requires admin privilege approval per account.</p>
          <div className="pt-2 text-[11px] text-slate-400 border-t border-slate-100 flex justify-between">
            <span>Sent: {metrics?.notifications.byChannel.email.sent || 0}</span>
            <span>Failed: {metrics?.notifications.byChannel.email.failed || 0}</span>
          </div>
        </div>

        <div className="bg-white p-4 sm:p-5 rounded-xl border border-slate-200 shadow-sm space-y-2">
          <div className="flex items-center justify-between font-semibold text-amber-700">
            <span className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4" />
              SMS Channel (HTTP Gateway)
            </span>
            <span className="text-xs bg-amber-50 px-2 py-0.5 rounded text-amber-800 font-bold">
              {metrics?.notifications.byChannel.sms.total || 0} Total
            </span>
          </div>
          <p className="text-xs text-slate-500">Requires admin privilege approval per account.</p>
          <div className="pt-2 text-[11px] text-slate-400 border-t border-slate-100 flex justify-between">
            <span>Sent: {metrics?.notifications.byChannel.sms.sent || 0}</span>
            <span>Failed: {metrics?.notifications.byChannel.sms.failed || 0}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
