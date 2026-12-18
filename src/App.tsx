import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { Footer } from './components/layout/Footer'
import { Header } from './components/layout/Header'
import { AuthProvider } from './features/auth/AuthProvider'
import { ProtectedRoute } from './features/auth/ProtectedRoute'
const LandingPage = lazy(() => import('./pages/LandingPage').then((module) => ({ default: module.LandingPage })))

const AuthForm = lazy(() => import('./features/auth/AuthForm').then((module) => ({ default: module.AuthForm })))
const AuthCallback = lazy(() => import('./features/auth/AuthForm').then((module) => ({ default: module.AuthCallback })))
const BatchDetailPage = lazy(() => import('./pages/BatchDetailPage').then((module) => ({ default: module.BatchDetailPage })))
const BatchesPage = lazy(() => import('./pages/BatchesPage').then((module) => ({ default: module.BatchesPage })))
const CompaniesPage = lazy(() => import('./pages/CompaniesPage').then((module) => ({ default: module.CompaniesPage })))
const CompanyDetailPage = lazy(() => import('./pages/CompanyDetailPage').then((module) => ({ default: module.CompanyDetailPage })))
const CodingSolvedPage = lazy(() => import('./pages/CodingSolvedPage').then((module) => ({ default: module.CodingSolvedPage })))
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })))
const MyBatchesPage = lazy(() => import('./pages/MyBatchesPage').then((module) => ({ default: module.MyBatchesPage })))
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((module) => ({ default: module.ProfilePage })))
const TopicPage = lazy(() => import('./pages/TopicPage').then((module) => ({ default: module.TopicPage })))
const AssessmentsPage = lazy(() => import('./pages/AssessmentsPage').then((module) => ({ default: module.AssessmentsPage })))
const MockAssessmentPage = lazy(() => import('./pages/AssessmentsPage').then((module) => ({ default: module.MockAssessmentPage })))
const AdminApp = lazy(() => import('./features/admin/AdminApp').then((module) => ({ default: module.AdminApp })))

function PublicLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-screen"><Header />{children}<Footer /></div>
}

export default function App() {
  return <BrowserRouter>
    <AuthProvider>
      <Suspense fallback={<main role="status" className="grid min-h-screen place-items-center">Loading page…</main>}>
        <Routes>
          <Route path="/" element={<PublicLayout><LandingPage /></PublicLayout>} />
          <Route path="/login" element={<AuthForm key="login" mode="login" />} />
          <Route path="/register" element={<AuthForm key="register" mode="register" />} />
          <Route path="/forgot-password" element={<AuthForm key="forgot" mode="forgot" />} />
          <Route path="/auth/reset" element={<AuthForm key="reset" mode="reset" />} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route path="/admin/*" element={<AdminApp />} />
          <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
          <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
          <Route path="/batches" element={<ProtectedRoute><BatchesPage /></ProtectedRoute>} />
          <Route path="/my-batches" element={<ProtectedRoute><MyBatchesPage /></ProtectedRoute>} />
          <Route path="/batches/:batchId" element={<ProtectedRoute><BatchDetailPage /></ProtectedRoute>} />
          <Route path="/batches/:batchId/topics/:topicId" element={<ProtectedRoute><TopicPage /></ProtectedRoute>} />
          <Route path="/coding-solved" element={<ProtectedRoute><CodingSolvedPage /></ProtectedRoute>} />
          <Route path="/companies" element={<ProtectedRoute><CompaniesPage /></ProtectedRoute>} />
          <Route path="/companies/:companyId" element={<ProtectedRoute><CompanyDetailPage /></ProtectedRoute>} />
          <Route path="/assessments" element={<ProtectedRoute><AssessmentsPage /></ProtectedRoute>} />
          <Route path="/assessments/:assessmentId" element={<ProtectedRoute><MockAssessmentPage /></ProtectedRoute>} />
          <Route path="*" element={<PublicLayout><main className="mx-auto max-w-4xl px-5 py-16">
            <h1 className="text-3xl font-bold">Page not found</h1>
            <Link to="/" className="mt-4 inline-block text-brand underline">Return home</Link>
          </main></PublicLayout>} />
        </Routes>
      </Suspense>
    </AuthProvider>
  </BrowserRouter>
}
