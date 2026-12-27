import Master from "@/ui/master";
import { secure } from "@/server/page";
export default function Page() {
  return secure(<Master />);
}
