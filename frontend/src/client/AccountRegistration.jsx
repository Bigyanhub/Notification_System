import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  LogIn,
  UserPlus,
  LogOut,
  Shield,
  CheckCircle,
  AlertCircle,
  Loader2,
  Bell,
  BellOff,
  Edit2,
  Save,
  KeyRound,
} from 'lucide-react';
import api from '../api/client';
import {
  isWebPushSupported,
  getExistingPushSubscription,
  subscribeToWebPush,
  unsubscribeFromWebPush,
} from '../utils/pushHelper';
import { detectBrowserTimezone, getTimezoneOptions } from '../utils/timezones';

export default function AccountRegistration() {
  const { user, isAuthenticated, login, register, logout, updateProfile } = useAuth();
  const defaultTimezone = detectBrowserTimezone();
  const timezoneOptions = getTimezoneOptions(user?.timezone);

  // 'login' | 'register' | 'forgot' | 'reset'
  const [mode, setMode] = useState('login');
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    phone: '',
    timezone: defaultTimezone,
    resetToken: '',
    newPassword: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  // Authenticated profile editing & Web Push state
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({
    fullName: '',
    phone: '',
    timezone: 'Asia/Kathmandu',
  });
  const [profileStatus, setProfileStatus] = useState(null);

  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushStatus, setPushStatus] = useState(null);

  useEffect(() => {
    if (user) {
      setProfileForm({
        fullName: user.full_name || '',
        phone: user.phone || '',
        timezone: user.timezone || 'Asia/Kathmandu',
      });
    }
  }, [user]);

  useEffect(() => {
    async function checkPush() {
      if (!isAuthenticated || !isWebPushSupported()) return;
      try {
        const sub = await getExistingPushSubscription();
        setPushSubscribed(Boolean(sub));
      } catch {
        setPushSubscribed(false);
      }
    }
    checkPush();
  }, [isAuthenticated]);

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
      } else if (mode === 'register') {
        await register(formData);
        setSuccessMsg('Account registered successfully!');
      } else if (mode === 'forgot') {
        const res = await api.post('/auth/forgot-password', { email: formData.email });
        const devToken = res.data?.token;
        setSuccessMsg(
          devToken
            ? `Reset token generated (dev mode): ${devToken}`
            : res.data?.message || 'If registered, a password reset link was generated.',
        );
        if (devToken) {
          setFormData((prev) => ({ ...prev, resetToken: devToken }));
          setMode('reset');
        }
      } else if (mode === 'reset') {
        await api.post('/auth/reset-password', {
          token: formData.resetToken.trim(),
          newPassword: formData.newPassword,
        });
        setSuccessMsg('Password updated successfully! Please sign in with your new password.');
        setMode('login');
      }
    } catch (err) {
      setError(err.message || 'Authentication failed. Please check credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setProfileStatus(null);
    setSubmitting(true);
    try {
      await updateProfile(profileForm);
      setProfileStatus({ success: 'Profile updated successfully.' });
      setEditingProfile(false);
    } catch (err) {
      setProfileStatus({ error: err.message || 'Failed to update profile.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnablePush = async () => {
    setPushStatus(null);
    setPushBusy(true);
    try {
      await subscribeToWebPush();
      setPushSubscribed(true);
      setPushStatus({ success: 'Browser Web Push notifications registered for this device!' });
    } catch (err) {
      setPushStatus({ error: err.message || 'Failed to register push subscription.' });
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushStatus(null);
    setPushBusy(true);
    try {
      await unsubscribeFromWebPush();
      setPushSubscribed(false);
      setPushStatus({ success: 'Browser Web Push unsubscribed for this device.' });
    } catch (err) {
      setPushStatus({ error: err.message || 'Failed to unsubscribe push notifications.' });
    } finally {
      setPushBusy(false);
    }
  };

  if (isAuthenticated && user) {
    return (
      <div className="w-full max-w-3xl space-y-5">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-800">Account Profile</h2>
          <p className="text-xs sm:text-sm text-slate-500">
            Manage your profile settings, timezone, channel privileges, and Web Push device registration.
          </p>
        </div>

        {/* Profile Card */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-xl">
                {user.full_name?.charAt(0) || 'U'}
              </div>
              <div>
                <h3 className="font-bold text-slate-800 text-base">{user.full_name}</h3>
                <p className="text-xs text-slate-500">{user.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingProfile(!editingProfile);
                  setProfileStatus(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-indigo-600 bg-indigo-50 hover:bg-indigo-100 transition cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
                {editingProfile ? 'Cancel Edit' : 'Edit Profile'}
              </button>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-600 bg-red-50 hover:bg-red-100 transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>

          {profileStatus && (
            <div
              className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                profileStatus.error
                  ? 'bg-red-50 text-red-700 border border-red-200'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{profileStatus.error || profileStatus.success}</span>
            </div>
          )}

          {editingProfile ? (
            <form onSubmit={handleProfileSave} className="space-y-4 text-xs sm:text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={profileForm.fullName}
                    onChange={(e) => setProfileForm((p) => ({ ...p, fullName: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="tel"
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="+9779800000000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Timezone</label>
                  <select
                    value={profileForm.timezone}
                    onChange={(e) => setProfileForm((p) => ({ ...p, timezone: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                  >
                    {timezoneOptions.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium rounded-lg transition cursor-pointer disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save Profile
                </button>
              </div>
            </form>
          ) : (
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
                <span className="text-slate-400 text-xs block">Web Push (This Device)</span>
                <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
                  <span
                    className={`font-semibold ${
                      pushSubscribed ? 'text-emerald-700' : 'text-slate-600'
                    }`}
                  >
                    {pushSubscribed ? 'Subscribed & Active' : 'Enabled on Account (Not Registered on Device)'}
                  </span>
                  {pushSubscribed ? (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleDisablePush}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-slate-200 hover:bg-slate-300 text-slate-700 font-medium rounded transition cursor-pointer disabled:opacity-50"
                    >
                      <BellOff className="w-3.5 h-3.5" />
                      {pushBusy ? 'Working...' : 'Unsubscribe Device'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={handleEnablePush}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded transition cursor-pointer disabled:opacity-50"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      {pushBusy ? 'Subscribing...' : 'Register Device Push'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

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
          {mode === 'login' && 'Sign In to Your Account'}
          {mode === 'register' && 'Create a New Account'}
          {mode === 'forgot' && 'Forgot Your Password?'}
          {mode === 'reset' && 'Reset Your Password'}
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          {mode === 'login' && 'Access your personal reminders and client schedules.'}
          {mode === 'register' && 'Register to manage reminders with multi-channel alerts.'}
          {mode === 'forgot' && 'Enter your email address to request a reset token.'}
          {mode === 'reset' && 'Paste your reset token and choose a new password.'}
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-4">
        {/* Toggle Mode */}
        {(mode === 'login' || mode === 'register') && (
          <div className="flex rounded-lg bg-slate-100 p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-1.5 rounded-md transition cursor-pointer ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 py-1.5 rounded-md transition cursor-pointer ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Register
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-lg text-xs flex items-start gap-2 break-all">
            <CheckCircle className="w-4 h-4 shrink-0 mt-0.5" />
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

          {(mode === 'login' || mode === 'register' || mode === 'forgot') && (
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
          )}

          {(mode === 'login' || mode === 'register') && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block font-medium text-slate-700">Password</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className="text-xs text-indigo-600 hover:underline cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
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
          )}

          {mode === 'register' && (
            <>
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
              <div>
                <label className="block font-medium text-slate-700 mb-1">Timezone</label>
                <select
                  name="timezone"
                  value={formData.timezone}
                  onChange={handleChange}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {mode === 'reset' && (
            <>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Reset Token</label>
                <input
                  type="text"
                  name="resetToken"
                  value={formData.resetToken}
                  onChange={handleChange}
                  placeholder="Paste reset token"
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">New Password (min 8 chars)</label>
                <input
                  type="password"
                  name="newPassword"
                  value={formData.newPassword}
                  onChange={handleChange}
                  placeholder="••••••••"
                  minLength={8}
                  required
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                />
              </div>
            </>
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
            ) : mode === 'register' ? (
              <>
                <UserPlus className="w-4 h-4" />
                Create Account
              </>
            ) : (
              <>
                <KeyRound className="w-4 h-4" />
                {mode === 'forgot' ? 'Request Reset Token' : 'Reset Password'}
              </>
            )}
          </button>

          {(mode === 'forgot' || mode === 'reset') && (
            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className="text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                ← Back to Sign In
              </button>
              {mode === 'forgot' && (
                <button
                  type="button"
                  onClick={() => setMode('reset')}
                  className="text-indigo-600 hover:underline cursor-pointer"
                >
                  Have a token? Reset now
                </button>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
