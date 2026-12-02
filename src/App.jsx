import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
import Onboarding from './pages/Onboarding';
import Dashboard from './pages/Dashboard';
import AttendanceGrid from './pages/AttendanceGrid';
import RosterUpload from './pages/RosterUpload';
import Reports from './pages/Reports';
import RolePlayMarks from './pages/RolePlayMarks';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 2, // 2 minutes
      retry: 1,
    },
  },
});

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <HashRouter>
          <Routes>
            {/* Public */}
            <Route path="/" element={<Login />} />

            {/* Protected but no layout (onboarding has its own layout) */}
            <Route
              path="/onboarding"
              element={
                <ProtectedRoute>
                  <Onboarding />
                </ProtectedRoute>
              }
            />

            {/* Protected with layout */}
            <Route
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/attendance/:assignmentId" element={<AttendanceGrid />} />
              <Route path="/roster/:sectionId" element={<RosterUpload />} />
              <Route path="/reports/:assignmentId" element={<Reports />} />
              <Route path="/roleplay-marks" element={<RolePlayMarks />} />
              <Route path="/roleplay-marks/:sectionId" element={<RolePlayMarks />} />
            </Route>

            {/* Fallback for unknown paths or OAuth error hashes */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </HashRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
