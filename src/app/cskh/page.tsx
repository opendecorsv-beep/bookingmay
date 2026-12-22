import { fetchBookings, getAuthUserAction } from '@/app/actions';
import { getCskhCustomers, getCskhBills } from '@/lib/store';
import CskhClient from './CskhClient';

export const dynamic = 'force-dynamic';

export default async function CskhPage() {
  const user = await getAuthUserAction();
  if (!user) {
    return null;
  }

  const [bookings, customers, bills] = await Promise.all([
    fetchBookings(),
    getCskhCustomers(),
    getCskhBills(),
  ]);

  return (
    <CskhClient
      initialBookings={bookings}
      initialCustomers={customers}
      initialBills={bills}
    />
  );
}
