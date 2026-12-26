import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import LoginPage    from "./pages/LoginPage.jsx";
import RegisterPage from "./pages/RegisterPage.jsx";
import ProjectsPage from "./pages/ProjectsPage/ProjectsPage.jsx";
import Workspace        from "./pages/Workspace.jsx";
import CadCraftPage     from "./pages/CadCraftPage.jsx";
import ClientReviewPage from "./pages/ClientReviewPage.jsx";
import RequireAuth      from "./components/RequireAuth.jsx";

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/"                     element={<Navigate to="/projects" replace />} />
        <Route path="/login"                element={<LoginPage />} />
        <Route path="/register"             element={<RegisterPage />} />
        <Route path="/client-review/:token" element={<ClientReviewPage />} />
        <Route path="/projects"             element={<RequireAuth><ProjectsPage /></RequireAuth>} />
        <Route path="/workspace/:drawingId" element={<RequireAuth><Workspace /></RequireAuth>} />
        <Route path="/cadcraft/:projectId"  element={<RequireAuth><CadCraftPage /></RequireAuth>} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
