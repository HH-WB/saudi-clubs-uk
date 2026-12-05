import { Suspense } from "react";
import CheckIn from "./check-in";

// Server wrapper: reading the route params inside Suspense keeps the production build prerenderable.
export default function CheckInPage({ params }: PageProps<"/organizer/events/[id]/check-in/[uid]">) {
  return (
    <Suspense fallback={<p className="p-6 text-center text-gray-500">جارٍ التحميل…</p>}>
      <WithIds params={params} />
    </Suspense>
  );
}

async function WithIds({ params }: Pick<PageProps<"/organizer/events/[id]/check-in/[uid]">, "params">) {
  const { id, uid } = await params;
  return <CheckIn id={id} uid={uid} />;
}
