import { auth } from '../firebase.js';
import { getUserClaims } from './auth.js';
import { isStaffClaims } from './staffNotify.js';

/** Nobody signed in, or a client in their own account: not the team */
export const sentByVisitor = async () => !auth?.currentUser
  || getUserClaims(auth.currentUser).then((c) => !isStaffClaims(c), () => false);
