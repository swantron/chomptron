// The parts of the Firebase SDK the page uses, bundled by scripts/build-firebase.mjs into
// vendor/firebase.js as one plain script (window.ChompFirebase), so the service worker can
// cache it with the rest of the app shell and an installed app opens with no signal.
export { initializeApp } from "firebase/app";
export {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut,
} from "firebase/auth";
export {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator,
  doc,
  collection,
  query,
  onSnapshot,
  setDoc,
  updateDoc,
  deleteField,
  FieldPath,
  serverTimestamp,
} from "firebase/firestore";
export {
  getStorage,
  connectStorageEmulator,
  ref,
  uploadString,
  getBytes,
  getMetadata,
} from "firebase/storage";
export {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from "firebase/app-check";
