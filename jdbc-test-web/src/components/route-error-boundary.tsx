import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export function RouteErrorBoundary() {
  const { t } = useTranslation();
  return (
    <div className="jdbc-app min-h-screen">
      <div className="jdbc-frame">
        <Card role="alert" className="panel mx-auto mt-12 max-w-xl text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="size-6" aria-hidden="true" />
          </div>
          <h1 className="page-title">{t("ui.unexpectedErrorTitle")}</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            {t("ui.unexpectedErrorDescription")}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button onClick={() => window.location.reload()}>
              {t("ui.reloadPage")}
            </Button>
            <Button asChild variant="outline">
              <Link to="/">{t("ui.returnDashboard")}</Link>
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
