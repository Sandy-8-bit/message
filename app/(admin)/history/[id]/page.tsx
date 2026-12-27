import { Detail } from "@/ui/history";
import { secure } from "@/server/page";
async function Campaign({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Detail id={id} />;
}
export default function Page(props: { params: Promise<{ id: string }> }) {
  return secure(<Campaign {...props} />);
}
