import { redirect } from 'next/navigation';
import { MAIN_ROOM_PATH } from '@/lib/mainRoom';

export default function CustomRoomConnection() {
  redirect(MAIN_ROOM_PATH);
}
