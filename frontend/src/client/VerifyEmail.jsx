import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle, AlertCircle, Loader2, Mail, RefreshCw, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

// Deduplicates React StrictMode double-mounts for the same verification token
const verificationRequests = new Map();

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token')?.trim() || '';
  const { verifyEmail, resendVerification } = useAuth();

  const [result, setResult] = useState(null);
  const [resendEmail, setResendEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resendFeedback, setResendFeedback] = useState(null);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Verify Email | Notification System';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  useEffect(() => {
    if (!token) return undefined;

    let cancelled = false;

    let reqPromise = verificationRequests.get(token);
    if (!reqPromise) {
      reqPromise = verifyEmail(token).finally(() => {
        setTimeout(() => {
          verificationRequests.delete(token);
        }, 3000);
      });
      verificationRequests.set(token, reqPromise);
    }

    reqPromise
      .then((data) => {
        if (cancelled) return;
        if (data?.alreadyVerified) {
          setResult({
            token,
            status: 'already_verified',
            message: data.message || 'Your email is already verified. You can sign in now.',
            verifiedEmail: '',
          });
        } else {
          setResult({
            token,
            status: 'success',
            message: data?.message || 'Email verified successfully! Your account is now active.',
            verifiedEmail: data?.user?.email || '',
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setResult({
          token,
          status: 'error',
          message: err.message || 'Verification failed. The link may be invalid or expired.',
          verifiedEmail: '',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [token, verifyEmail]);

  const activeResult = result && result.token === token ? result : null;
  const status = !token ? 'missing' : activeResult ? activeResult.status : 'verifying';
  const message = !token
    ? 'No verification token was found in this link.'
    : activeResult
      ? activeResult.message
      : 'Verifying your email address...';
  const verifiedEmail = activeResult?.verifiedEmail || '';

  const handleResend = async (e) => {
    e.preventDefault();
    setResendFeedback(null);
    setResending(true);
    try {
      const data = await resendVerification(resendEmail);
      setResendFeedback({
        type: 'success',
        text:
          data?.message ||
          'If an unverified account exists for this email, a new verification link has been sent.',
      });
    } catch (err) {
      setResendFeedback({
        type: 'error',
        text: err.message || 'Unable to resend verification email.',
      });
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto py-6 space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 sm:p-7 space-y-5">
        {status === 'verifying' && (
          <div className="text-center space-y-3" role="status" aria-live="polite">
            <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
              <Loader2 className="w-6 h-6 animate-spin" aria-hidden="true" />
            </div>
            <h1 className="text-lg font-bold text-slate-800">Verifying Your Email</h1>
            <p className="text-xs sm:text-sm text-slate-500">{message}</p>
          </div>
        )}

        {status === 'success' && (
          <div className="text-center space-y-4" role="status" aria-live="polite">
            <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg sm:text-xl font-bold text-slate-800">Email Verified!</h1>
              <p className="text-xs sm:text-sm text-slate-600">
                {verifiedEmail ? (
                  <>
                    <span className="font-semibold text-slate-800">{verifiedEmail}</span> is now verified and signed in.
                  </>
                ) : (
                  message
                )}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <Link
                to="/dashboard"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium rounded-lg transition"
              >
                Go to Dashboard
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <Link
                to="/account"
                className="flex-1 inline-flex items-center justify-center px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-medium rounded-lg transition"
              >
                Account Profile
              </Link>
            </div>
          </div>
        )}

        {status === 'already_verified' && (
          <div className="text-center space-y-4" role="status" aria-live="polite">
            <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg sm:text-xl font-bold text-slate-800">Already Verified</h1>
              <p className="text-xs sm:text-sm text-slate-600">{message}</p>
            </div>
            <div className="pt-2">
              <Link
                to="/account"
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium rounded-lg transition"
              >
                Sign In to Your Account
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}

        {(status === 'error' || status === 'missing') && (
          <div className="space-y-4">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                <AlertCircle className="w-7 h-7" aria-hidden="true" />
              </div>
              <h1 className="text-lg sm:text-xl font-bold text-slate-800">Verification Failed</h1>
              <p className="text-xs sm:text-sm text-red-700" role="alert">
                {message}
              </p>
            </div>

            <form onSubmit={handleResend} className="pt-3 border-t border-slate-100 space-y-3">
              <p className="text-xs text-slate-600">
                Need a fresh link? Enter your registered email address below.
              </p>
              <div>
                <label htmlFor="verify-resend-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  id="verify-resend-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  spellCheck={false}
                  required
                  value={resendEmail}
                  onChange={(e) => setResendEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 bg-white"
                />
              </div>

              {resendFeedback && (
                <div
                  role={resendFeedback.type === 'error' ? 'alert' : 'status'}
                  className={`p-2.5 rounded-lg text-xs flex items-start gap-2 ${
                    resendFeedback.type === 'error'
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {resendFeedback.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Mail className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span>{resendFeedback.text}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={resending}
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-medium rounded-lg transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {resending ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="w-4 h-4" aria-hidden="true" />
                )}
                Resend Verification Link
              </button>
            </form>

            <div className="text-center pt-1">
              <Link to="/account" className="text-xs text-indigo-600 hover:underline">
                ← Back to Sign In
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
