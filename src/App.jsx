import { Navigate, Route, Routes } from "react-router-dom";
import ProtectedRoute from "./components/ProtectedRoute";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Products from "./pages/Products";
import Stock from "./pages/Stock";
import Billing from "./pages/Billing";
import Sales from "./pages/Sales";
import Returns from "./pages/Returns";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";

const ownerOnly = (element) => (
  <ProtectedRoute roles={["owner"]}>{element}</ProtectedRoute>
);

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/billing" element={<Billing />} />
        <Route path="/sales" element={<Sales />} />
        <Route path="/returns" element={<Returns />} />
        <Route path="/products" element={ownerOnly(<Products />)} />
        <Route path="/stock" element={ownerOnly(<Stock />)} />
        <Route path="/reports" element={ownerOnly(<Reports />)} />
        <Route path="/settings" element={ownerOnly(<Settings />)} />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
