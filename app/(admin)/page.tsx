import { secure } from "@/server/page";
import Send from "@/ui/send";
export default function Page() {
  return secure(<Send />);
}
