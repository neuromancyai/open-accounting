import { memo, useEffect, useState } from "react";
import { Button } from "@mui/material";
import Arrow from "@mui/icons-material/ArrowForward";
import LawIcon from "@mui/icons-material/GavelOutlined";
import Check from "@mui/icons-material/CheckCircleRounded";
import { Link } from "react-router";
import { api } from "./state.js";
import { money } from "./display.js";
import { createSectionScroll, Features, SectionNavigation } from "./LandingFeatures.js";
import {
  Activity,
  Landing,
  LaunchFooter,
  Launch,
  LaunchHeader,
  Welcome,
  LaunchActions,
  InvoiceIllustration,
} from "./Launcher.styles.js";

export const Brand = memo(function Brand() {
  return (
    <Link className="brand" to="/">
      <img src="/favicon.svg" width="34" height="34" alt="" />
      Open Accounting
    </Link>
  );
});
export const Footer = memo(function Footer() {
  return (
    <LaunchFooter className="launch-foot">
      <small>
        © 2026 <a href="https://neuromancy.ai/">Neuromancy.ai</a>
      </small>
    </LaunchFooter>
  );
});
export const CatalogLink = memo(function CatalogLink() {
  return (
    <Button
      startIcon={<LawIcon />}
      data-action="laws"
      component={Link}
      to="/laws"
      aria-label="Katalog předpisů"
      title="Katalog předpisů"
    >
      Katalog předpisů
    </Button>
  );
});

const count = new Intl.NumberFormat("cs-CZ");

function LiveStats() {
  const { stats, isError } = api.useStatsQuery(undefined, {
    pollingInterval: 15_000,
    skipPollingIfUnfocused: true,
    refetchOnFocus: true,
    refetchOnReconnect: true,
    selectFromResult: ({ currentData, isError }) => ({ stats: currentData, isError }),
  });
  const total = stats && money(stats.totalCzk).replace(/,00$/, "");
  return (
    <Activity className="live-stats" aria-label="Statistiky od začátku roku">
      {stats && <time dateTime={String(stats.year)}>Za rok {stats.year}</time>}
      {isError && <small>{stats ? "Aktualizace se nezdařila" : "Statistiky nejsou dostupné"}</small>}
      <dl>
        <div>
          <dt title="Uživatelé, kteří vystavili nebo přijali fakturu">Aktivní uživatelé</dt>
          <dd>{stats ? count.format(stats.users) : "—"}</dd>
        </div>
        <div>
          <dt>Vydané a přijaté faktury</dt>
          <dd>{stats ? count.format(stats.invoices) : "—"}</dd>
        </div>
        <div>
          <dt>Celková hodnota faktur</dt>
          <dd data-long={total && total.length > 14}>
            {total ? (
              <>
                {total} <span>Kč</span>
              </>
            ) : (
              "—"
            )}
          </dd>
        </div>
      </dl>
    </Activity>
  );
}

export const Launcher = memo(function Launcher() {
  const [navigation] = useState(createSectionScroll);
  useEffect(() => {
    document.title = "Otevřené účetnictví pro firmy a OSVČ · Open Accounting";
  }, []);
  return (
    <Landing data-landing>
      <SectionNavigation navigation={navigation} />
      <Launch id="uvod" tabIndex={-1} className="cover" aria-label="Open Accounting">
        <LaunchHeader>
          <Brand />
          <nav className="quick-links" aria-label="Hlavní navigace">
            <CatalogLink />
            <Button data-action="sign-in" variant="outlined" component={Link} to="/sign-in">
              Přihlásit se
            </Button>
          </nav>
        </LaunchHeader>
        <Welcome className="welcome">
          <div className="intro">
            <h1>
              Otevřené účetnictví <em>pro firmy a OSVČ</em>
            </h1>
            <p>Moderní řešení pro OSVČ i velké firmy, které je zcela otevřené, kompletní a programovatelné</p>
            <LaunchActions>
              <Button
                size="large"
                data-action="sign-up"
                variant="contained"
                endIcon={<Arrow />}
                component={Link}
                to="/sign-up"
              >
                Vytvořit účet
              </Button>
              <Button
                size="large"
                data-action="more"
                variant="outlined"
                aria-controls="doklady"
                onClick={() => navigation.showSection("doklady")}
              >
                Zjistit víc
              </Button>
            </LaunchActions>
          </div>
          <InvoiceIllustration aria-hidden="true">
            <div className="sheet behind"></div>
            <div className="sheet example-sheet">
              <div className="paper-title">
                <img src="/favicon.svg" width="36" alt="" />
                <div>
                  Faktura <small>č. 260100011</small>
                </div>
              </div>
              <div className="paper-buyer">
                Odběratel<b>Pekařství Klas s.r.o.</b>
              </div>
              <div className="paper-row">
                Grafické práce<b>8 800 Kč</b>
              </div>
              <div className="paper-row">
                DPH 21 %<b>1 848 Kč</b>
              </div>
              <div className="paper-row paper-sum">
                Celkem<b>10 648 Kč</b>
              </div>
            </div>
            <div className="paid-stamp">
              <Check /> Uhrazeno
            </div>
          </InvoiceIllustration>
        </Welcome>
        <LiveStats />
      </Launch>
      <Features footer={<Footer />} showSection={navigation.showSection} />
    </Landing>
  );
});
