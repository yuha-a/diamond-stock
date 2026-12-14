let sdk, auth, db, config;
export const missingConfig = () => {
  const c = window.DIAMOND_STOCK_CONFIG;
  return [
    ...["apiKey", "projectId", "authDomain", "appId"]
      .filter((k) => !String(c?.firebase?.[k] || "").trim())
      .map((k) => "firebase." + k),
    ...(!String(c?.allowedEmail || "").trim() ? ["allowedEmail"] : []),
  ];
};
export const configured = () => missingConfig().length === 0;
export async function init(onUser) {
  if (!configured()) return false;
  config = window.DIAMOND_STOCK_CONFIG;
  const base = "https://www.gstatic.com/firebasejs/11.10.0/firebase-";
  const [a, b, c] = await Promise.all([
    import(base + "app.js"),
    import(base + "auth.js"),
    import(base + "firestore.js"),
  ]);
  sdk = { ...b, ...c };
  const app = a.initializeApp(config.firebase);
  auth = b.getAuth(app);
  db = c.getFirestore(app);
  await b.setPersistence(auth, b.browserLocalPersistence);
  b.onAuthStateChanged(auth, async (u) => {
    if (
      u &&
      (!u.emailVerified ||
        u.email?.toLowerCase() !== config.allowedEmail.trim().toLowerCase())
    ) {
      await b.signOut(auth);
      onUser(null, "許可されていないアカウントです。");
      return;
    }
    onUser(u);
  });
  return true;
}
export const signIn = () =>
  sdk.signInWithPopup(auth, new sdk.GoogleAuthProvider());
export const signOut = () => sdk.signOut(auth);
const ref = (uid, id) => sdk.doc(db, "users", uid, "stock", id);
export async function push(uid, id, op) {
  return sdk.runTransaction(db, async (tx) => {
    const r = ref(uid, id),
      s = await tx.get(r),
      old = s.exists() ? s.data() : null;
    if (old?.op === op.op) return old.rev;
    if ((old?.rev || "") !== op.base)
      throw new Error(
        "他の端末で変更されたデータがあります。競合を解消してください。",
      );
    const rev = op.op;
    tx.set(r, {
      rev,
      op: op.op,
      deleted: op.value === null,
      ...(op.value !== null ? { payload: op.value } : {}),
    });
    return rev;
  });
}
export async function pull(uid) {
  const snap = await sdk.getDocsFromServer(
    sdk.collection(db, "users", uid, "stock"),
  );
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
}
