export type Episode = {
  id: string;
  slot: "manana" | "tarde" | "noche" | "escuchas";
  titulo: string;
  resumen: string;
  publicado_en: string;
  duracion_s: number;
  capitulos: { titulo: string; inicio_s: number }[];
  transcripcion: string;
  estado: string;
  origen: string;
  nombre_archivo: string | null;
  fecha_programa: string | null;
  show_slug: string | null;
  posicion_s: number;
  escuchado: boolean;
  tiene_audio: boolean;
};

export type Me = {
  user: { id: string; email: string; nombre: string; quiet_start: string; quiet_end: string; push_enabled: boolean };
  unread: number;
  admin: boolean;
  demo: boolean;
  devSecret: boolean;
  youtube: { conectado: boolean; cuenta: string; write_opt_in: boolean; modo: string } | null;
  estacion: { tipo: string; activa: boolean; voice_only: boolean; stream_url: string | null; stream_titulo: string | null };
  consentimiento: boolean;
  runtime: {
    authMode: string;
    youtubeMode: string;
    recognitionProvider: string;
    sttProvider: string;
    ttsProvider: string;
    mockHermes: boolean;
    vapidPublicKey: string;
  };
};
