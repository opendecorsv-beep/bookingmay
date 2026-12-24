import { fetchReceptionLogs, fetchRecentBookings, getAuthUserAction } from "@/app/actions";
import ReceptionClient from "@/components/ReceptionClient";

export const dynamic = 'force-dynamic';

export default async function ReceptionPage() {
  const user = await getAuthUserAction();
  if (!user) {
    return null;
  }

  const [logs, allBookings] = await Promise.all([
    fetchReceptionLogs(),
    fetchRecentBookings(7)
  ]);

  return (
    <div className="max-w-6xl mx-auto">
      <ReceptionClient initialLogs={logs} allBookings={allBookings} />
    </div>
  );
}
