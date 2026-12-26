import { type Text, t } from "./i18n";

/** Why a command failed, as `tauri/src/failure.rs` sends it. */
export interface Failure {
  code: string;
  detail: string | null;
  cause: Failure | null;
}

const aside = (text: Text) => (detail: string | null) => (detail ? `${t(text)} (${detail})` : t(text));

const texts: Record<string, Text | ((detail: string | null) => string)> = {
  invalidCredentials: "credenciales inválidas o caducadas; vuelve a añadir la cuenta en Ajustes",
  noSession: "no hay sesión guardada para esta cuenta; vuelve a añadirla en Ajustes",
  signInNotCompleted: "inicio de sesión cancelado, sin permisos o sin respuesta a tiempo",
  network: aside("sin conexión o servidor inaccesible"),
  protocol: aside("petición o respuesta no válida"),
  cursorExpired: "el punto de sincronización ha caducado",
  notFound: "no encontrado",
  storage: aside("error de almacenamiento"),
  unsupported: aside("operación no soportada por este proveedor"),
  printFailed: "no se ha podido imprimir",
  printerUnavailable: "la impresora no está disponible",
  badPages: "esas páginas no existen; escribe, por ejemplo, 1-3, 5",
  unknownLabel: "etiqueta desconocida",
  labelExists: "ya hay una etiqueta con ese nombre",
  draftsTakeNoLabels: "los borradores no admiten etiquetas",
  unknownMailbox: "buzón desconocido",
  noSpamFolder: "esta cuenta no tiene carpeta de spam",
  noInbox: "esta cuenta no tiene bandeja de entrada",
  notOnThisComputer: "la conversación no está en este equipo; sincroniza primero",
  partlyDone: (detail) => {
    const [done = "", all = ""] = detail?.split("/") ?? [];
    return t("solo se aplicó a {done} de {all} mensajes", { done, all });
  },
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
  unknownSignature: "esa firma ya no existe",
  invalidPicture: "esa imagen no sirve: solo PNG, JPEG o GIF, de hasta 256 KB y 1200 píxeles de lado",
  draftChanged: "este borrador ha cambiado o ya no está; sincroniza y ábrelo otra vez",
  attachmentsChanged: "la lista de adjuntos no coincide con la de Gmail; no se ha guardado nada",
  accountExists: "esa cuenta ya está conectada",
  alreadySigningIn: "ya hay un inicio de sesión en curso",
  noGoogleClient: "esta compilación no incluye las credenciales de Google",
  signInCancelled: "inicio de sesión cancelado",
  syncRunning: "espera a que termine la sincronización",
  noAccounts: "no hay cuentas que sincronizar",
  notSynced: (detail) => (detail === "1" ? t("1 cuenta no se sincronizó") : t("{n} cuentas no se sincronizaron", { n: detail ?? "" })),
  badConversation: "conversación no válida",
  badMessage: "mensaje no válido",
  badFile: "ese archivo no se puede leer como un mensaje",
  noTrayIcon: "no se pudo poner el icono de Nido junto al reloj",
  badLink: "ese enlace no se puede abrir",
  linkNotOpened: "no se pudo abrir el enlace",
  noDownloads: "no se encuentra la carpeta de Descargas",
  unknownView: "vista desconocida",
};

/** The text of a failure. Tauri itself fails with plain strings: they go as they are. */
export function explain(e: unknown): string {
  if (typeof e !== "object" || e === null || !("code" in e)) return String(e);
  const { code, detail, cause } = e as Failure;
  const text = texts[code];
  const said = text === undefined ? code : typeof text === "string" ? t(text) : text(detail);
  return cause ? `${said}: ${explain(cause)}` : said;
}
