import React from 'react';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppProvider, useApp } from './context/AppContext';
import { IS_STATIC_PAGES } from './lib/api';
import { AppShell } from './components/layout/AppShell';
import { AuthPage } from './pages/AuthPage';
import { AssistantPage } from './pages/AssistantPage';
import { OverviewPage } from './pages/OverviewPage';
import { AgentsPage } from './pages/AgentsPage';
import { AgentDetailPage } from './pages/AgentDetailPage';
import { ContextHubPage } from './pages/ContextHubPage';
import { WorkflowStudioPage } from './pages/WorkflowStudioPage';
import { ToolRegistryPage } from './pages/ToolRegistryPage';
import { TracesPage } from './pages/TracesPage';
import { TraceDetailPage } from './pages/TraceDetailPage';
import { EvaluationsPage } from './pages/EvaluationsPage';
import { EvaluationDetailPage } from './pages/EvaluationDetailPage';
import { GovernancePage } from './pages/GovernancePage';
import { CostAnalyticsPage } from './pages/CostAnalyticsPage';
import { SettingsPage } from './pages/SettingsPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15000,
      retry: 1,
    },
  },
});

const AppRoutes: React.FC = () => {
  const { user, loadingAuth } = useApp();

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-[#080B12] flex items-center justify-center text-sm text-slate-400">
        Initializing ContextOS Enterprise Runtime...
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/agents" element={<AgentsPage />} />
        <Route path="/agents/:id" element={<AgentDetailPage />} />
        <Route path="/context" element={<ContextHubPage />} />
        <Route path="/workflows" element={<WorkflowStudioPage />} />
        <Route path="/tools" element={<ToolRegistryPage />} />
        <Route path="/traces" element={<TracesPage />} />
        <Route path="/traces/:id" element={<TraceDetailPage />} />
        <Route path="/evaluations" element={<EvaluationsPage />} />
        <Route path="/evaluations/:id" element={<EvaluationDetailPage />} />
        <Route path="/governance" element={<GovernancePage />} />
        <Route path="/costs" element={<CostAnalyticsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
};

export default function App() {
  const Router = IS_STATIC_PAGES ? HashRouter : BrowserRouter;
  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <Router>
          <AppRoutes />
        </Router>
      </AppProvider>
    </QueryClientProvider>
  );
}
