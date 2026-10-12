import { DirectionProvider } from "@base-ui/react/direction-provider"
import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router"

import { dirOf } from "@workspace/i18n"
import { I18nProvider, useI18n } from "@workspace/i18n/react"

import { siteConfig } from "@/config/site"
import appCss from "@workspace/ui/globals.css?url"

import { ThemeProvider } from "@workspace/ui/components/theme-provider"

import { getLocale } from "@/server/locale"

const themeInitScript = `
(function() {
  try {
    var theme = localStorage.getItem("theme") || "system";
    var isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", isDark);
  } catch (e) {}
})();
`

export const Route = createRootRoute({
  // Resolved on the server for the first paint (correct lang/dir, no LTR→RTL flash).
  beforeLoad: async () => ({ locale: await getLocale() }),

  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      {
        title: siteConfig.name,
      },
      {
        name: "description",
        content: siteConfig.description,
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "32x32",
        href: `${import.meta.env.BASE_URL}favicon-32x32.png`,
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "16x16",
        href: `${import.meta.env.BASE_URL}favicon-16x16.png`,
      },
      {
        rel: "icon",
        type: "image/x-icon",
        href: `${import.meta.env.BASE_URL}favicon.ico`,
      },
    ],
  }),

  notFoundComponent: NotFound,

  shellComponent: RootDocument,
})

function NotFound() {
  const { t } = useI18n()
  return (
    <main className="container mx-auto p-4 pt-16">
      <h1 className="text-2xl font-semibold">404 · {t("errors.notFound")}</h1>
      <p className="mt-2 text-muted-foreground">{t("errors.notFoundBody")}</p>
    </main>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  const { locale } = Route.useRouteContext()
  const dir = dirOf(locale)
  return (
    <html lang={locale} dir={dir} suppressHydrationWarning>
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>

      <body>
        <DirectionProvider direction={dir}>
          <I18nProvider locale={locale}>
            <ThemeProvider>{children}</ThemeProvider>
          </I18nProvider>
        </DirectionProvider>
        <Scripts />
      </body>
    </html>
  )
}
