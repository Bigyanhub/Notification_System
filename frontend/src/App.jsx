import React from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";

// Client Side Pages
import ClientLayout from "./client/ClientLayout";
import ClientDashboard from "./client/ClientDashboard";
import MyReminders from "./client/MyReminders";
import Clients from "./client/Clients";
import ClientHistory from "./client/ClientHistory";
import AccountRegistration from "./client/AccountRegistration";
import VerifyEmail from "./client/VerifyEmail";

// Admin Side Pages
import AdminLayout from "./admin/AdminLayout";
import AdminDashboard from "./admin/AdminDashboard";
import ManageAccounts from "./admin/ManageAccounts";
import ChannelControls from "./admin/ChannelControls";
import SystemLogs from "./admin/SystemLogs";

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Default redirect to /dashboard */}
          <Route path="/" element={<Navigate to="/dashboard" replace />} />

          {/* Client Side Routes */}
          <Route element={<ClientLayout />}>
            <Route path="/dashboard" element={<ClientDashboard />} />
            <Route path="/reminders" element={<MyReminders />} />
            <Route path="/myservice" element={<Navigate to="/reminders" replace />} />
            <Route path="/clients" element={<Clients />} />
            <Route path="/history" element={<ClientHistory />} />
            <Route path="/account" element={<AccountRegistration />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
          </Route>

          {/* Admin Side Routes (/admin) */}
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminDashboard />} />
            <Route path="accounts" element={<ManageAccounts />} />
            <Route path="channels" element={<ChannelControls />} />
            <Route path="logs" element={<SystemLogs />} />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
