import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Search, History, Smartphone, Mail, MessageSquare, CheckCircle, AlertTriangle, Loader2, LogIn } from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function ClientHistory() {
  const { isAuthenticated } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filterChannel, setFilterChannel] = useState('All');
  const [search, setSearch] = useState('');

  useEffect(() => {
    async function loadLogs() {
      if (!isAuthenticated) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const params = new URLSearchParams();
        if (filterChannel !== 'All') {
          params.append('channel', filterChannel.toLowerCase());
        }

        const res = await api.get(`/notifications/logs?${params.toString()}`);
        setLogs(res.data?.logs || []);
      } catch (err) {
        console.error('Failed to load notification logs:', err);
      } finally {
        setLoading(false);
      }
    }

    loadLogs();
  }, [isAuthenticated, filterChannel]);

  const filteredLogs = logs.filter((item) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      item.reminder_title?.toLowerCase().includes(q) ||
      item.channel?.toLowerCase().includes(q) ||
      item.recipient_name?.toLowerCase().includes(q) ||
      item.recipient_email?.toLowerCase().includes(q)
    );
  });

  const getChannelIcon = (channel) => {
    switch (channel) {
      case 'push':
        return <Smartphone className="w-4 h-4 text-emerald-600" title="Web Push" />;
      case 'email':
        return <Mail className="w-4 h-4 text-indigo-600" title="Email" />;
      case 'sms':
        return <MessageSquare className="w-4 h-4 text-amber-600" title="SMS" />;
      default:
        return null;
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 sm:p-12 text-center shadow-sm max-w-lg mx-auto">
        <History className="w-10 h-10 text-indigo-500 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-slate-800">Sign In Required</h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1 mb-5">
          Sign in to inspect your reminder notification audit history.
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
    <div className="space-y-4 sm:space-y-5">
      <div>
        <h2 className="text-lg sm:text-xl font-bold text-slate-800">Notification History</h2>
        <p className="text-xs sm:text-sm text-slate-500">
          Immutable audit log of all Push, SMS, and Email notifications dispatched for your reminders.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 justify-between bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="relative flex-1 w-full sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by reminder title, recipient..."
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
          />
        </div>

        <div className="flex flex-wrap gap-1.5 shrink-0">
          {['All', 'Push', 'Email', 'SMS'].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilterChannel(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition cursor-pointer ${
                filterChannel === t
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 tracking-wider">
                <th className="py-3 px-4">Log #</th>
                <th className="py-3 px-4">Reminder Title</th>
                <th className="py-3 px-4">Channel</th>
                <th className="py-3 px-4">Recipient</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Sent Timestamp</th>
                <th className="py-3 px-4">Attempts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="7" className="py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-600" />
                    Loading delivery audit logs...
                  </td>
                </tr>
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-12 sm:py-16 text-center">
                    <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-600">No notification logs recorded</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Logs will appear here once the scheduler triggers your reminders.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/75 transition">
                    <td className="py-3 px-4 font-mono text-slate-500">#{log.id}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{log.reminder_title}</td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5 capitalize font-medium text-slate-700">
                        {getChannelIcon(log.channel)}
                        <span>{log.channel}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-800">{log.recipient_name || `User #${log.recipient_user_id}`}</div>
                      {log.recipient_email && (
                        <div className="text-[11px] text-slate-400">{log.recipient_email}</div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      {log.status === 'sent' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800">
                          <CheckCircle className="w-3 h-3" />
                          Sent
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800" title={log.error_message || 'Failed'}>
                          <AlertTriangle className="w-3 h-3" />
                          Failed
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600 font-mono text-xs">{log.sent_at}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {log.attempt_count > 1 ? (
                        <span className="font-semibold text-amber-600">Attempt {log.attempt_count}</span>
                      ) : (
                        <span>1</span>
                      )}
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
