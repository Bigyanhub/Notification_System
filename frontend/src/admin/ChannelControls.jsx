import React, { useState, useEffect, useCallback } from 'react';
import {
  Smartphone,
  Mail,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Send,
  Loader2,
} from 'lucide-react';
import api from '../api/client';

export default function ChannelControls() {
  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [testChannel, setTestChannel] = useState('email');
  const [testRecipient, setTestRecipient] = useState('');
  const [testMessage, setTestMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const loadChannelStatus = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.get('/admin/channels/status');
      setStatusData(res.data?.channels || null);
    } catch (err) {
      setError(err.message || 'Failed to load channel diagnostics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadChannelStatus();
  }, [loadChannelStatus]);

  const handleSendTest = async (e) => {
    e.preventDefault();
    setSending(true);
    setTestResult(null);
    setError(null);
    try {
      const res = await api.post('/admin/channels/test', {
        channel: testChannel,
        recipient: testRecipient.trim() || undefined,
        message: testMessage.trim() || undefined,
      });
      setTestResult(res.data);
    } catch (err) {
      setError(err.message || 'Test dispatch failed.');
    } finally {
      setSending(false);
    }
  };

  const renderBadge = (configured, verified) => {
    if (configured && verified !== false) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Live Configured
        </span>
      );
    }
    if (configured && verified === false) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-800">
          <AlertTriangle className="w-3.5 h-3.5" />
          Connection Error
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800">
        Console Fallback Mode
      </span>
    );
  };

  return (
    <div className="w-full max-w-4xl space-y-5 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-800">
            Delivery Channel Diagnostics & Controls
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Inspect system-wide Push, SMTP Email, and SMS Gateway readiness from server environment configuration, or trigger diagnostic test alerts. Per-account Email/SMS toggles live in Manage Accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={loadChannelStatus}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium rounded-lg transition cursor-pointer shrink-0 shadow-xs"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Re-verify Connections
        </button>
      </div>

      {error && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !statusData ? (
        <div className="bg-white p-10 rounded-xl border border-slate-200 text-center text-slate-400 text-xs">
          <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-emerald-600" />
          Inspecting delivery providers...
        </div>
      ) : statusData && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs sm:text-sm">
          {/* Web Push */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg">
                <Smartphone className="w-5 h-5" />
              </div>
              {renderBadge(statusData.push.configured)}
            </div>
            <div>
              <h2 className="font-bold text-slate-800 text-sm">Browser Web Push</h2>
              <p className="text-xs text-slate-500 mt-0.5">W3C VAPID Protocol</p>
            </div>
            <div className="pt-2 border-t border-slate-100 text-xs space-y-1 text-slate-600">
              <div>
                <span className="text-slate-400">Subject:</span>{' '}
                <span className="font-mono">{statusData.push.subject || 'Not set'}</span>
              </div>
              <div>
                <span className="text-slate-400">Public Key:</span>{' '}
                <span className="font-mono">{statusData.push.publicKeyPreview || 'Missing in .env'}</span>
              </div>
            </div>
          </div>

          {/* Email SMTP */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="p-2 bg-indigo-50 text-indigo-600 rounded-lg">
                <Mail className="w-5 h-5" />
              </div>
              {renderBadge(statusData.email.configured, statusData.email.verified)}
            </div>
            <div>
              <h2 className="font-bold text-slate-800 text-sm">Email Channel</h2>
              <p className="text-xs text-slate-500 mt-0.5">SMTP via Nodemailer</p>
            </div>
            <div className="pt-2 border-t border-slate-100 text-xs space-y-1 text-slate-600">
              <div>
                <span className="text-slate-400">Host:</span>{' '}
                <span className="font-mono">
                  {statusData.email.host ? `${statusData.email.host}:${statusData.email.port}` : 'Not set'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">From:</span>{' '}
                <span className="font-mono">{statusData.email.from || 'Not set'}</span>
              </div>
              <div className="text-[11px] text-slate-500">{statusData.email.message}</div>
            </div>
          </div>

          {/* SMS Gateway */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="p-2 bg-amber-50 text-amber-600 rounded-lg">
                <MessageSquare className="w-5 h-5" />
              </div>
              {renderBadge(statusData.sms.configured)}
            </div>
            <div>
              <h2 className="font-bold text-slate-800 text-sm">SMS Channel</h2>
              <p className="text-xs text-slate-500 mt-0.5">HTTP Gateway Adapter</p>
            </div>
            <div className="pt-2 border-t border-slate-100 text-xs space-y-1 text-slate-600">
              <div>
                <span className="text-slate-400">Gateway:</span>{' '}
                <span className="font-mono break-all">{statusData.sms.gatewayUrl || 'Not set'}</span>
              </div>
              <div>
                <span className="text-slate-400">Sender ID:</span>{' '}
                <span className="font-mono">{statusData.sms.senderId}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Diagnostic Test Dispatcher */}
      <form
        onSubmit={handleSendTest}
        className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200 shadow-sm space-y-4 text-xs sm:text-sm"
      >
        <div>
          <h2 className="font-bold text-slate-800 text-sm sm:text-base">Send Test Notification</h2>
          <p className="text-xs text-slate-500">
            Verify provider credentials by dispatching a live (or console-fallback) test alert.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block font-medium text-slate-700 mb-1">Channel</label>
            <select
              value={testChannel}
              onChange={(e) => setTestChannel(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
            >
              <option value="email">Email (SMTP)</option>
              <option value="sms">SMS (Gateway)</option>
              <option value="push">Web Push (Current Admin)</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Target {testChannel === 'email' ? 'Email' : testChannel === 'sms' ? 'Phone' : 'User ID'} (Optional)
            </label>
            <input
              type="text"
              value={testRecipient}
              onChange={(e) => setTestRecipient(e.target.value)}
              placeholder={
                testChannel === 'email'
                  ? 'Defaults to your email'
                  : testChannel === 'sms'
                    ? 'Defaults to your phone'
                    : 'Defaults to your user ID'
              }
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Test Message (Optional)</label>
            <input
              type="text"
              value={testMessage}
              onChange={(e) => setTestMessage(e.target.value)}
              placeholder="Diagnostic ping..."
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
            />
          </div>
        </div>

        {testResult && (
          <div
            className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
              testResult.delivered
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`}
          >
            {testResult.delivered ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>
              <strong>{testResult.channel.toUpperCase()}</strong> ({testResult.mode}) to{' '}
              <code>{testResult.recipient}</code>:{' '}
              {testResult.delivered
                ? `Delivered (MessageId: ${testResult.messageId})`
                : `Failed (${testResult.error || 'Unknown error'})`}
            </span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-medium rounded-lg transition cursor-pointer w-full sm:w-auto shadow-xs disabled:opacity-50"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Send Test Alert
          </button>
        </div>
      </form>
    </div>
  );
}
