import type { ReactNode } from "react";
import { Boxes } from "lucide-react";

interface AuthLayoutProps {
  title: string;
  description: string;
  children: ReactNode;
}

/** The two-panel frame shared by sign-in and the other signed-out pages. */
export function AuthLayout({ title, description, children }: AuthLayoutProps) {
  return (
    <main className="login-page">
      <section className="login-brand-panel">
        <div className="login-brand-content">
          <div className="login-brand">
            <div className="login-brand-mark">
              <Boxes size={25} />
            </div>

            <div>
              <div className="login-brand-name">Unified-CS</div>
              <div className="login-brand-caption">Enterprise Suite</div>
            </div>
          </div>

          <div className="login-brand-message">
            <span className="login-eyebrow">UNIFIED CONTROL SYSTEM</span>

            <h1>
              One workspace.
              <br />
              Complete control.
            </h1>

            <p>
              Bring your people, operations, and business processes together
              in one connected enterprise platform.
            </p>
          </div>

          <div className="login-brand-footer">
            Secure enterprise resource planning
          </div>
        </div>
      </section>

      <section className="login-form-panel">
        <div className="login-form-container">
          <div className="login-mobile-brand">
            <div className="login-brand-mark">
              <Boxes size={23} />
            </div>

            <span>Unified-CS</span>
          </div>

          <div className="login-heading">
            <h2>{title}</h2>
            <p>{description}</p>
          </div>

          {children}
        </div>

        <div className="login-copyright">
          © {new Date().getFullYear()} Unified-CS. All rights reserved.
        </div>
      </section>
    </main>
  );
}
