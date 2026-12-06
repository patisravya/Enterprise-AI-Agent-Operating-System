import React, { useEffect, useState } from 'react';
import { ArrowLeft, Cpu, Lock, Mail, User as UserIcon, Building2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, Card } from '../components/ui/Primitives';

export const AuthPage: React.FC<{
  initialMode?: 'login' | 'register';
  onBack?: () => void;
}> = ({ initialMode = 'login', onBack }) => {
  const { login, register } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [orgName, setOrgName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(fullName, email, password, orgName);
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    setError('');
    setMode(nextMode);
    if (nextMode === 'register' && email === 'sravya@acmetech.io') {
      setEmail('');
      setPassword('');
    }
  };

  const fillSeededDemo = () => {
    setMode('login');
    setError('');
    setEmail('sravya@acmetech.io');
    setPassword('contextos-demo');
  };

  return (
    <div className="min-h-screen bg-[#080B12] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to ContextOS Home
          </button>
        )}
        <div className="text-center">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#3B82F6] to-[#22D3EE] flex items-center justify-center mx-auto mb-3 shadow-lg">
            <Cpu className="w-6 h-6 text-white" />
          </div>
          <h1 className="text-xl font-semibold text-slate-100">ContextOS</h1>
          <p className="text-xs text-slate-400 mt-1">
            The Operating System for Enterprise AI Agents
          </p>
        </div>

        <Card className="p-6 space-y-4">
          <div className="flex rounded-lg bg-[#080B12] p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'login' ? 'bg-[#1B2638] text-white' : 'text-slate-400'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'register' ? 'bg-[#1B2638] text-white' : 'text-slate-400'
              }`}
            >
              Register Organization
            </button>
          </div>

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-fullname" className="block text-xs text-slate-400 mb-1">
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                    <input
                      id="auth-fullname"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Sravya"
                      className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#080B12] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="auth-orgname" className="block text-xs text-slate-400 mb-1">
                    Organization Name
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                    <input
                      id="auth-orgname"
                      required
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      placeholder="Acme Technologies"
                      className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#080B12] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs text-slate-400 mb-1">
                Enterprise Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  id="auth-email"
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#080B12] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs text-slate-400 mb-1">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  id="auth-password"
                  required
                  minLength={6}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Minimum 6 characters' : 'Enter password'}
                  className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#080B12] border border-slate-800 text-sm text-slate-100 focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? 'Authenticating...' : mode === 'login' ? 'Sign In to ContextOS' : 'Create Workspace'}
            </Button>
          </form>

          {mode === 'login' && (
            <div className="pt-2 border-t border-slate-800 text-center space-y-2">
              <Button variant="secondary" type="button" className="w-full" onClick={fillSeededDemo}>
                Fill Acme Technologies Seeded Credentials
              </Button>
              <p className="text-[11px] text-slate-500">
                Authenticates with JWT access + rotating refresh token verification.
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
