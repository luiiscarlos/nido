/** Why a command failed, as `tauri/src/failure.rs` sends it. */
export interface Failure {
  code: string;
  detail: string | null;
  cause: Failure | null;
}

const aside = (text: string) => (detail: string | null) => (detail ? `${text} (${detail})` : text);

const texts: Record<string, string | ((detail: string | null) => string)> = {
  invalidCredentials: "credenciales inválidas o caducadas; vuelve a añadir la cuenta en Ajustes",
  noSession: "no hay sesión guardada para esta cuenta; vuelve a añadirla en Ajustes",
  signInNotCompleted: "inicio de sesión cancelado, sin permisos o sin respuesta a tiempo",
  network: aside("sin conexión o servidor inaccesible"),
  protocol: aside("petición o respuesta no válida"),
  cursorExpired: "el punto de sincronización ha caducado",
  notFound: "no encontrado",
  storage: aside("error de almacenamiento"),
  unsupported: aside("operación no soportada por este proveedor"),
  unknownLabel: "etiqueta desconocida",
  draftsTakeNoLabels: "los borradores no admiten etiquetas",
  unknownMailbox: "buzón desconocido",
  noSpamFolder: "esta cuenta no tiene carpeta de spam",
  noInbox: "esta cuenta no tiene bandeja de entrada",
  notOnThisComputer: "la conversación no está en este equipo; sincroniza primero",
  partlyDone: (detail) => `solo se aplicó a ${detail?.replace("/", " de ")} mensajes`,
  badAddress: "hay una dirección que no es válida",
  noRecipient: "falta el destinatario",
  unreadableFile: "no se pudo leer un adjunto",
  filesTooLarge: "los adjuntos pasan de 18 MB",
  maybeSent: "puede que el mensaje haya salido, mira en Enviados antes de reintentar",
  inOutbox: "este borrador espera en la bandeja de salida; edítalo desde allí",
  notInOutbox: "ese mensaje ya no está en la bandeja de salida",
  sendingNow: "espera a que termine el envío",
  nameTooLong: "el nombre es demasiado largo",
  unknownAccount: "cuenta desconocida",
  draftChanged: "este borrador ha cambiado o ya no está; sincroniza y ábrelo otra vez",
  attachmentsChanged: "la lista de adjuntos no coincide con la de Gmail; no se ha guardado nada",
  alreadySigningIn: "ya hay un inicio de sesión en curso",
  noGoogleClient: "esta compilación no incluye las credenciales de Google",
  signInCancelled: "inicio de sesión cancelado",
  syncRunning: "espera a que termine la sincronización",
  noAccounts: "no hay cuentas que sincronizar",
  notSynced: (detail) => (detail === "1" ? "1 cuenta no se sincronizó" : `${detail} cuentas no se sincronizaron`),
  badConversation: "conversación no válida",
  badMessage: "mensaje no válido",
  badLink: "ese enlace no se puede abrir",
  linkNotOpened: "no se pudo abrir el enlace",
  noDownloads: "no se encuentra la carpeta de Descargas",
  unknownView: "vista desconocida",
};

/** The text of a failure. Tauri itself fails with plain strings: they go as they are. */
export function explain(e: unknown): string {
  if (typeof e !== "object" || e === null || !("code" in e)) return String(e);
  const { code, detail, cause } = e as Failure;
  const text = texts[code] ?? code;
  const said = typeof text === "string" ? text : text(detail);
  return cause ? `${said}: ${explain(cause)}` : said;
}
