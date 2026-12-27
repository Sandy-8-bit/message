import History from "@/ui/history";
import { secure } from "@/server/page";
export default function Page() {
  return secure(<History />);
}
