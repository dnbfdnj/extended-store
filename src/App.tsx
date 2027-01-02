import { useEffect } from 'react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { ArrowUpRight, PageShell } from './components';
import { ConfigProvider } from './config';
import { getSeasonalTheme } from './seasonal';
import AdminPage from './pages/AdminPage';
import Checkout from './pages/Checkout';
import DevelopersPage from './pages/DevelopersPage';
import GuidesPage from './pages/GuidesPage';
import Home from './pages/Home';
import RefundsPage from './pages/RefundsPage';
import TermsPage from './pages/TermsPage';
import OrderPage, { OrderSuccess } from './pages/OrderPage';
import SupportPage from './pages/SupportPage';
import TicketPage from './pages/TicketPage';
import TrackPage from './pages/TrackPage';
import VerifyPage from './pages/VerifyPage';

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const timer = window.setTimeout(() => {
        document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
      return () => window.clearTimeout(timer);
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

function SeasonalThemeSync() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    const override = new URLSearchParams(search).get('theme');
    document.documentElement.dataset.theme = getSeasonalTheme(new Date(), override).key;
  }, [pathname, search]);
  return null;
}

function NotFound() {
  return (
    <div className="container state-page">
      <div className="state-card">
        <span className="section-label">404</span>
        <h1>
          This page went <em className="serif-accent">dark.</em>
        </h1>
        <p>The link is wrong or the page moved. The store and support desk are still open.</p>
        <div className="state-actions">
          <Link to="/" className="btn btn-primary">
            Back to store <ArrowUpRight size={16} />
          </Link>
          <Link to="/support" className="btn btn-outline">
            Open support
          </Link>
        </div>
      </div>
    </div>
  );
}

function StoreRoute({ children }: { children: React.ReactNode }) {
  return <PageShell>{children}</PageShell>;
}

export default function App() {
  return (
    <ConfigProvider>
      <BrowserRouter>
        <ScrollToTop />
        <SeasonalThemeSync />
        <Routes>
          <Route
            path="/"
            element={
              <StoreRoute>
                <Home />
              </StoreRoute>
            }
          />
          <Route
            path="/checkout"
            element={
              <StoreRoute>
                <Checkout />
              </StoreRoute>
            }
          />
          <Route
            path="/order/success"
            element={
              <StoreRoute>
                <OrderSuccess />
              </StoreRoute>
            }
          />
          <Route
            path="/order/:ref"
            element={
              <StoreRoute>
                <OrderPage />
              </StoreRoute>
            }
          />
          <Route
            path="/track"
            element={
              <StoreRoute>
                <TrackPage />
              </StoreRoute>
            }
          />
          <Route
            path="/support"
            element={
              <StoreRoute>
                <SupportPage />
              </StoreRoute>
            }
          />
          <Route
            path="/support/ticket"
            element={
              <StoreRoute>
                <TicketPage />
              </StoreRoute>
            }
          />
          <Route
            path="/verify"
            element={
              <StoreRoute>
                <VerifyPage />
              </StoreRoute>
            }
          />
          <Route
            path="/guides"
            element={
              <StoreRoute>
                <GuidesPage />
              </StoreRoute>
            }
          />
          <Route
            path="/terms"
            element={
              <StoreRoute>
                <TermsPage />
              </StoreRoute>
            }
          />
          <Route
            path="/refunds"
            element={
              <StoreRoute>
                <RefundsPage />
              </StoreRoute>
            }
          />
          <Route
            path="/developers"
            element={
              <StoreRoute>
                <DevelopersPage />
              </StoreRoute>
            }
          />
          <Route path="/admin" element={<AdminPage />} />
          <Route
            path="*"
            element={
              <StoreRoute>
                <NotFound />
              </StoreRoute>
            }
          />
        </Routes>
      </BrowserRouter>
    </ConfigProvider>
  );
}
