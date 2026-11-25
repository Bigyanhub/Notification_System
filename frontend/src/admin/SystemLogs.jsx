import React, { useState, useEffect, useCallback } from 'react';
import { Search, History, Smartphone, Mail, MessageSquare, CheckCircle, AlertTriangle, Loader2 } from 'lucide-react';
import api from '../api/client';

export default function SystemLogs() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [channel, setChannel] = useState('All');
  const [status, setStatus] = useState('All');

  const fetchLogs = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      params.append('limit', '50');
      if (channel !== 'All') params.append('channel', channel.toLowerCase());
      if (status !== 'All') params.append('status', status.toLowerCase());
      if (search.trim()) params.append('search', search.trim());

      const res = await api.get(`/admin/logs?${params.toString()}`);
      setLogs(res.data?.logs || []);
    } catch (err) {
      console.error('Failed to load system logs:', err);
    } finally {
      setLoading(false);
    }
  }, [channel, status, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchLogs();
    }, 300);
    return () => clearTimeout(timer);
  }, [fetchLogs]);

  const getChannelIcon = (c) => {
    switch (c) {
      case 'push':
        return <Smartphone className="w-4 h-4 text-emerald-600" />;
      case 'email':
        return <Mail className="w-4 h-4 text-indigo-600" />;
      case 'sms':
        return <MessageSquare className="w-4 h-4 text-amber-600" />;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div>
        <h1 className="text-lg sm:text-xl font-bold text-slate-800">System Delivery Logs</h1>
        <p className="text-xs sm:text-sm text-slate-500">
          Global notification audit telemetry across all platform reminders and user accounts.
        </p>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 justify-between bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200 shadow-sm">
        <div className="relative flex-1 w-full sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by reminder, owner, or recipient email..."
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex flex-wrap gap-1.5">
            {['All', 'Push', 'Email', 'SMS'].map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setChannel(item)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition cursor-pointer ${
                  channel === item
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5 border-l border-slate-200 pl-3">
            {['All', 'Sent', 'Failed'].map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setStatus(item)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition cursor-pointer ${
                  status === item
                    ? 'bg-slate-800 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 tracking-wider">
                <th className="py-3 px-4">Log #</th>
                <th className="py-3 px-4">Reminder Title</th>
                <th className="py-3 px-4">Account Owner</th>
                <th className="py-3 px-4">Recipient</th>
                <th className="py-3 px-4">Channel</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Attempts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && logs.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-600" />
                    Loading system logs...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 sm:py-16 text-center">
                    <History className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-600">No system logs found</p>
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/75 transition">
                    <td className="py-3 px-4 font-mono text-slate-500">#{log.id}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{log.reminder_title}</td>
                    <td className="py-3 px-4">
                      <div className="text-slate-800">{log.owner_name}</div>
                      <div className="text-[11px] text-slate-400">{log.owner_email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-slate-800">{log.recipient_name}</div>
                      <div className="text-[11px] text-slate-400">
                        {log.recipient_email || log.recipient_phone || `User #${log.recipient_user_id}`}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-1.5 capitalize font-medium text-slate-700">
                        {getChannelIcon(log.channel)}
                        <span>{log.channel}</span>
                      </div>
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
                    <td className="py-3 px-4 text-slate-600 font-medium">
                      {log.attempt_count > 1 ? (
                        <span className="text-amber-600">Attempt {log.attempt_count}</span>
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
