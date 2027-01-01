import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/hooks/useAuth";
import { CallProvider, useCall } from "@/contexts/CallContext";
import { UpdateProvider } from "@/contexts/UpdateContext";
import { AppUpdateBanner } from "@/components/AppUpdateBanner";
import { MediaPlayerProvider } from "@/contexts/MediaPlayerContext";
import { WorkspaceProvider } from "@/contexts/WorkspaceContext";
import { EnvironmentProvider } from "@/contexts/EnvironmentContext";
import { JointConnectionGuard } from "@/components/JointConnectionGuard";
import { SwitchVeil } from "@/components/SwitchVeil";
import { AppShell } from "@/components/layout/AppShell";
import { AppErrorBoundary } from "@/components/layout/AppErrorBoundary";
import { BootLauncher } from "@/components/BootLauncher";
import { AveriaLogo } from "@/components/AveriaLogo";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import News from "./pages/News";
import AveriaAI from "./pages/AveriaAI";

const Scanner = lazy(() => import("./pages/Scanner"));
const Pricing = lazy(() => import("./pages/Pricing"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const DashboardSettings = lazy(() => import("./pages/DashboardSettings"));
const PaymentSuccess = lazy(() => import("./pages/PaymentSuccess"));
const AdminVault = lazy(() => import("./pages/AdminVault"));
const Social = lazy(() => import("./pages/Social"));
const Chat = lazy(() => import("./pages/Chat"));
const Debunked = lazy(() => import("./pages/Debunked"));
const ArticleDetail = lazy(() => import("./pages/ArticleDetail"));
const JointDashboard = lazy(() => import("./pages/JointDashboard"));
const Trade = lazy(() => import("./pages/Trade"));
const Projects = lazy(() => import("./pages/Projects"));
const NotFound = lazy(() => import("./pages/NotFound"));

const RouteFallback = () => (
  <div className="min-h-[60dvh] w-full flex items-center justify-center bg-background">
    <AveriaLogo size="md" animate />
  </div>
);

const DirectCallGate = ({ children }: { children: React.ReactNode }) => {
  const { activeCall, isCallMinimized, isDirectCallPending } = useCall();
  const hasDirectFlag =
    typeof window !== "undefined" && Boolean((window as any).__AVERIA_DIRECT_CALL__);
  const hasUrlCallAction =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("callAction") === "answer";
  const showDirectScreen =
    hasDirectFlag || hasUrlCallAction || isDirectCallPending || Boolean(activeCall && !isCallMinimized);

  if (showDirectScreen) {
    return (
      <div className="fixed inset-0 w-screen h-[100dvh] bg-[#07080d] z-[100]" />
    );
  }

  return <>{children}</>;
};

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <UpdateProvider>
      <CallProvider>
      <MediaPlayerProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <AppUpdateBanner />
        <DirectCallGate>
        <BrowserRouter>
          <EnvironmentProvider>
          <WorkspaceProvider>
          <SwitchVeil />
          <BootLauncher />
          <JointConnectionGuard />
          <AppErrorBoundary>
          <AppShell>
          <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/index" element={<Index />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/news" element={<News />} />
            <Route path="/scanner" element={<Scanner />} />
            <Route path="/pricing" element={<Pricing />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/dashboard/settings" element={<DashboardSettings />} />
            <Route path="/payment-success" element={<PaymentSuccess />} />
            <Route path="/admin-vault" element={<AdminVault />} />
            <Route path="/social" element={<Social />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/averia-ai" element={<AveriaAI />} />
            <Route path="/debunked" element={<Debunked />} />
            <Route path="/article" element={<ArticleDetail />} />
            <Route path="/joint/:id" element={<JointDashboard />} />
            <Route path="/trade" element={<Trade />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
          </AppShell>
          </AppErrorBoundary>
          </WorkspaceProvider>
          </EnvironmentProvider>
        </BrowserRouter>
        </DirectCallGate>
      </TooltipProvider>
      </MediaPlayerProvider>
      </CallProvider>
      </UpdateProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
