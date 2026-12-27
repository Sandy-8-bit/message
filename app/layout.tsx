import "./globals.css";
import { Provider } from "@/ui/shared";

export const metadata = {
  title: "Relay | WhatsApp Messaging",
  description: "WhatsApp messaging workspace",
  robots: { index: false, follow: false },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
