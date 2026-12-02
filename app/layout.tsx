import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Большая закупка — книга домашних заготовок",
  description: "Около 20 заготовок и 2–3 недели свободы от кухни. Рецепты, меню и список продуктов в одной электронной книге.",
  referrer: "strict-origin",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <head>
        <link rel="stylesheet" href="/fonts/fonts.css" />
        <link rel="stylesheet" href="/site-tokens.css" />
      </head>
      <body>{children}</body>
    </html>
  );
}
