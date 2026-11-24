import React, { useState, useEffect, useCallback } from 'react';
import { Search, Users, Shield, Check, X, Loader2, AlertCircle } from 'lucide-react';
import api from '../api/client';

export default function ManageAccounts() {
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [togglingId, setTogglingId] = useState(null);
  const [error, setError] = useState(null);

  const fetchAccounts = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (search.trim()) params.append('search', search.trim());
      params.append('limit', '50');

      const res = await api.get(`/admin/accounts?${params.toString()}`);
      setAccounts(res.data?.accounts || []);
    } catch (err) {
      console.error('Failed to load accounts:', err);
      setError(err.message || 'Failed to fetch accounts.');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchAccounts();
    }, 300);
    return () => clearTimeout(timer);
  }, [fetchAccounts]);

  const handleToggleChannel = async (account, channelKey) => {
    const targetId = account.id;
    const currentVal = account[channelKey];
    const payload = {};

    if (channelKey === 'is_email_channel_enabled') {
      payload.isEmailChannelEnabled = !currentVal;
    } else if (channelKey === 'is_sms_channel_enabled') {
      payload.isSmsChannelEnabled = !currentVal;
    }

    try {
      setTogglingId(targetId);
      const res = await api.patch(`/admin/accounts/${targetId}/channels`, payload);
      const updated = res.data?.account;

      setAccounts((prev) =>
        prev.map((acc) => (acc.id === targetId ? { ...acc, ...updated } : acc)),
      );
    } catch (err) {
      alert(`Failed to update channel: ${err.message}`);
    } finally {
      setTogglingId(null);
    }
  };

  const handleStatusChange = async (account, newStatus) => {
    try {
      setTogglingId(account.id);
      const res = await api.patch(`/admin/accounts/${account.id}/channels`, {
        status: newStatus,
      });
      const updated = res.data?.account;
      setAccounts((prev) =>
        prev.map((acc) => (acc.id === account.id ? { ...acc, ...updated } : acc)),
      );
    } catch (err) {
      alert(`Failed to update account status: ${err.message}`);
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-800">Manage Accounts & Channels</h1>
          <p className="text-xs sm:text-sm text-slate-500">
            View registered user accounts and toggle expensive Email/SMS notification capabilities.
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, phone..."
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[950px] text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500 tracking-wider">
                <th className="py-3 px-4">Account ID</th>
                <th className="py-3 px-4">User Details</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Reminders / Clients</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-center">Web Push</th>
                <th className="py-3 px-4 text-center">Email Channel</th>
                <th className="py-3 px-4 text-center">SMS Channel</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && accounts.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-600" />
                    Loading accounts...
                  </td>
                </tr>
              ) : accounts.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 sm:py-16 text-center">
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium text-slate-600">No accounts found</p>
                  </td>
                </tr>
              ) : (
                accounts.map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-50/75 transition">
                    <td className="py-3 px-4 font-mono text-slate-500">#{acc.id}</td>

                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{acc.full_name}</div>
                      <div className="text-xs text-slate-400">{acc.email}</div>
                      {acc.phone && <div className="text-[11px] text-slate-400">{acc.phone}</div>}
                    </td>

                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${
                          acc.role === 'superadmin'
                            ? 'bg-purple-100 text-purple-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {acc.role === 'superadmin' && <Shield className="w-3 h-3" />}
                        {acc.role}
                      </span>
                    </td>

                    <td className="py-3 px-4">
                      <div className="text-slate-700">
                        <span className="font-medium">{acc.reminder_count}</span> reminders
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {acc.client_count} managed contact(s)
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <select
                        value={acc.status}
                        onChange={(e) => handleStatusChange(acc, e.target.value)}
                        disabled={togglingId === acc.id}
                        className="text-xs px-2 py-1 border border-slate-200 rounded-md bg-white capitalize font-medium outline-none cursor-pointer"
                      >
                        <option value="active">Active</option>
                        <option value="suspended">Suspended</option>
                        <option value="contact">Contact</option>
                        <option value="invited">Invited</option>
                      </select>
                    </td>

                    <td className="py-3 px-4 text-center">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-emerald-50 text-emerald-700">
                        Always On
                      </span>
                    </td>

                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleChannel(acc, 'is_email_channel_enabled')}
                        disabled={togglingId === acc.id}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                          acc.is_email_channel_enabled
                            ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {acc.is_email_channel_enabled ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            Enabled
                          </>
                        ) : (
                          <>
                            <X className="w-3.5 h-3.5 text-slate-400" />
                            Disabled
                          </>
                        )}
                      </button>
                    </td>

                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggleChannel(acc, 'is_sms_channel_enabled')}
                        disabled={togglingId === acc.id}
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
                          acc.is_sms_channel_enabled
                            ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {acc.is_sms_channel_enabled ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-amber-600" />
                            Enabled
                          </>
                        ) : (
                          <>
                            <X className="w-3.5 h-3.5 text-slate-400" />
                            Disabled
                          </>
                        )}
                      </button>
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
