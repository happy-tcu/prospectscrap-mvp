import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { ProgramProvider } from "@/contexts/ProgramContext";
import { ScanQueueProvider } from "@/contexts/ScanQueueContext";
import AuthGate from "@/components/AuthGate";
import ShortcutsHelp from "@/components/ShortcutsHelp";
import FeedbackDialog from "@/components/FeedbackDialog";
import AppShell from "@/components/AppShell";
import Dashboard from "./pages/Dashboard";
import Index from "./pages/Index";
import Contacts from "./pages/Contacts";
import NotFound from "./pages/NotFound";
import Programs from "./pages/Programs";
import ProgramDetail from "./pages/ProgramDetail";
import JoinProgram from "./pages/JoinProgram";
import Queue from "./pages/Queue";

const App = () => (
  <AuthProvider>
    <ProgramProvider>
      <TooltipProvider>
        <Sonner />
        <ShortcutsHelp />
        <FeedbackDialog />
        <BrowserRouter>
          <Routes>
            <Route path="/join/:token" element={<JoinProgram />} />
            {import.meta.env.DEV && (
              <Route path="/__preview" element={<AppShell><Dashboard /></AppShell>} />
            )}
            <Route
              path="*"
              element={
                <AuthGate>
                  <ScanQueueProvider>
                  <AppShell>
                    <Routes>
                      <Route path="/" element={<Dashboard />} />
                      <Route path="/scan" element={<Index />} />
                      <Route path="/queue" element={<Queue />} />
                      <Route path="/contacts" element={<Contacts />} />
                      <Route path="/programs" element={<Programs />} />
                      <Route path="/programs/:id" element={<ProgramDetail />} />
                      <Route path="*" element={<NotFound />} />
                    </Routes>
                  </AppShell>
                  </ScanQueueProvider>
                </AuthGate>
              }
            />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </ProgramProvider>
  </AuthProvider>
);

export default App;
