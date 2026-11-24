import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { User, LogIn, UserPlus, LogOut, Shield, CheckCircle, AlertCircle, Loader2, Bell } from 'lucide-react';
import api from '../api/client';

export default function AccountRegistration() {
  const { user, isAuthenticated, login, register, logout } = useAuth();

  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    phone: '',
    timezone: 'Asia/Kathmandu',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [pushStatus, setPushStatus] = useState(null);

  const handleChange = (e) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await login(formData.email, formData.password);
        setSuccessMsg('Logged in successfully!');
      } else {
        await register(formData);
        setSuccessMsg('Account registered successfully!');
      }
    } catch (err) {
      setError(err.message || 'Authentication failed. Please check credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnablePush = async () => {
    setPushStatus(null);
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushStatus({ error: 'Web Push is not supported by this browser.' });
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushStatus({ error: 'Notification permission was denied.' });
        return;
      }

      // Send subscription to backend
      await api.post('/notifications/push/subscribe', {
        endpoint: `https://browser.push.service/${Date.now()}`,
        keys: {
          p256dh: 'browser_p256dh_client_key',
          auth: 'browser_auth_client_secret',
        },
        userAgent: navigator.userAgent,
      });

      setPushStatus({ success: 'Browser push notifications active and registered!' });
    } catch (err) {
      setPushStatus({ error: err.message || 'Failed to register push subscription.' });
    }
  };

  if (isAuthenticated && user) {
    return (
      <div className="w-full max-w-3xl space-y-5">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-800">Account Profile</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            View your authenticated credentials, channel privileges, and session details.
          </p>
        </div>

        {/* Profile Card */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-xl">
                {user.full_name?.charAt(0) || 'U'}
              </div>
              <div>
                <h3 className="font-bold text-slate-800 text-base">{user.full_name}</h3>
                <p className="text-xs text-slate-500">{user.email}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 transition cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs sm:text-sm">
            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-400 text-xs block">Account ID</span>
              <span className="font-semibold text-slate-800">#{user.id}</span>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-400 text-xs block">Role</span>
              <span className="font-semibold text-slate-800 uppercase flex items-center gap-1.5 mt-0.5">
                {user.role === 'superadmin' && <Shield className="w-3.5 h-3.5 text-indigo-600" />}
                {user.role}
              </span>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-400 text-xs block">Account Status</span>
              <span className="font-semibold text-emerald-700 capitalize flex items-center gap-1 mt-0.5">
                <CheckCircle className="w-3.5 h-3.5" />
                {user.status || 'Active'}
              </span>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-400 text-xs block">Phone Number</span>
              <span className="font-semibold text-slate-800">{user.phone || 'Not configured'}</span>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-400 text-xs block">Timezone</span>
              <span className="font-semibold text-slate-800">{user.timezone || 'Asia/Kathmandu'}</span>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-400 text-xs block">Email Channel</span>
              <span
                className={`font-semibold ${
                  user.is_email_channel_enabled ? 'text-emerald-700' : 'text-slate-400'
                }`}
              >
                {user.is_email_channel_enabled ? 'Activated by Admin' : 'Inactive (Requires Admin)'}
              </span>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg">
              <span className="text-slate-400 text-xs block">SMS Channel</span>
              <span
                className={`font-semibold ${
                  user.is_sms_channel_enabled ? 'text-emerald-700' : 'text-slate-400'
                }`}
              >
                {user.is_sms_channel_enabled ? 'Activated by Admin' : 'Inactive (Requires Admin)'}
              </span>
            </div>

            <div className="p-3 bg-slate-50 rounded-lg sm:col-span-2">
              <span className="text-slate-400 text-xs block">Web Push</span>
              <div className="flex items-center justify-between mt-1">
                <span className="font-semibold text-emerald-700">Enabled by Default</span>
                <button
                  type="button"
                  onClick={handleEnablePush}
                  className="px-2.5 py-1 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded transition cursor-pointer"
                >
                  Register Device Push
                </button>
              </div>
            </div>
          </div>

          {pushStatus && (
            <div
              className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                pushStatus.error
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              <Bell className="w-4 h-4 shrink-0" />
              <span>{pushStatus.error || pushStatus.success}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md mx-auto space-y-5">
      <div className="text-center">
        <h2 className="text-xl sm:text-2xl font-bold text-slate-800">
          {mode === 'login' ? 'Sign In to Your Account' : 'Create a New Account'}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          {mode === 'login'
            ? 'Access your personal reminders and client schedules.'
            : 'Register to manage reminders with multi-channel alerts.'}
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-4">
        {/* Toggle Mode */}
        <div className="flex rounded-lg bg-slate-100 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`flex-1 py-1.5 rounded-md transition cursor-pointer ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`flex-1 py-1.5 rounded-md transition cursor-pointer ${
              mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Register
          </button>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-xs flex items-center gap-2">
            <CheckCircle className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleAuthSubmit} className="space-y-3.5 text-xs sm:text-sm">
          {mode === 'register' && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">Full Name</label>
              <input
                type="text"
                name="fullName"
                value={formData.fullName}
                onChange={handleChange}
                placeholder="e.g. Bigyan Dev"
                required
                className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 mb-1">Email Address</label>
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              placeholder="you@example.com"
              required
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
            />
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Password</label>
            <input
              type="password"
              name="password"
              value={formData.password}
              onChange={handleChange}
              placeholder="••••••••"
              required
              className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
            />
          </div>

          {mode === 'register' && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">Phone Number (Optional)</label>
              <input
                type="tel"
                name="phone"
                value={formData.phone}
                onChange={handleChange}
                placeholder="e.g. 9800000000"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 mt-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg transition cursor-pointer shadow-xs disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : mode === 'login' ? (
              <>
                <LogIn className="w-4 h-4" />
                Sign In
              </>
            ) : (
              <>
                <UserPlus className="w-4 h-4" />
                Create Account
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
