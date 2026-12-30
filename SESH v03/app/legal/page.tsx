import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CONTACT_EMAIL, MIN_AGE, OWNER, OWNER_PLACE, UPDATED } from "@/lib/legal";

/** Privacy policy and terms of use, in one page: /legal#privacidad and /legal#terminos. */
export const metadata: Metadata = {
  title: "SESH · Privacidad y términos",
  description: "Política de privacidad y términos y condiciones de Sesh Play!",
};

const contact = CONTACT_EMAIL ? (
  <a href={`mailto:${CONTACT_EMAIL}`} className="underline">
    {CONTACT_EMAIL}
  </a>
) : (
  <strong>[mail de contacto a definir]</strong>
);

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-4 flex-col gap-3">
      <h2 className="font-display text-2xl uppercase leading-none">{title}</h2>
      {children}
    </section>
  );
}

function Item({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="font-display text-base uppercase leading-tight">{title}</h3>
      <div className="flex flex-col gap-1.5 text-base leading-snug [&_li]:ml-5 [&_li]:list-disc">{children}</div>
    </div>
  );
}

export default function LegalPage() {
  return (
    <main className="h-dvh select-text overflow-y-auto bg-card text-card-foreground">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-5 pb-16 pt-6">
        <header className="flex flex-col gap-3">
          <Link href="/" className="font-display text-sm uppercase underline">
            ← Volver al juego
          </Link>
          <h1 className="font-display text-3xl uppercase leading-none">Privacidad y términos</h1>
          <p className="text-sm text-muted-foreground">Última actualización: {UPDATED}</p>
          <nav className="flex gap-4 font-display text-sm uppercase">
            <a href="#privacidad" className="underline">
              Privacidad
            </a>
            <a href="#terminos" className="underline">
              Términos
            </a>
          </nav>
        </header>

        <Section id="privacidad" title="Política de privacidad">
          <Item title="Quién es responsable">
            <p>
              Sesh Play! (&quot;SESH&quot;) es un juego hecho por {OWNER}, de {OWNER_PLACE}, que es el responsable de los datos que
              se describen acá. Para cualquier consulta escribí a {contact}.
            </p>
          </Item>

          <Item title="Qué datos juntamos">
            <ul>
              <li>
                <strong>Si entrás con Google:</strong> el identificador que Google le da a tu cuenta y tu nombre de pila. No vemos tu
                mail, tus contactos ni nada más de tu cuenta.
              </li>
              <li>
                <strong>Tu progreso:</strong> un id de jugador al azar, tus monedas, tablas, colores, quests, prestigio y mejor
                combo.
              </li>
              <li>
                <strong>Lo que publicás en el park:</strong> el nombre que elegís, tus graffitis (con tu id de jugador como autor),
                tu mejor combo de la semana en el ranking y, si elegís mostrarla, tu tabla. Si mandás tu fantasma, la línea que
                grabaste, con tu nombre, tu ropa y tu tabla: la ve quien tenga el link (guardamos los últimos 10).
              </li>
              <li>
                <strong>Si estás en una crew:</strong> su nombre, quiénes la integran (nombre y código público de cada uno),
                quién la armó y a quién invitaron. Lo ven los miembros, y el nombre de tu crew aparece en tu tarjeta pública.
              </li>
              <li>
                <strong>Métricas de uso:</strong> eventos anónimos (entraste, patinaste, hiciste una quest, grabaste o compartiste
                un clip) con tu id al azar y la fecha. No guardan tu nombre, tu IP ni tu dispositivo. También usamos Vercel
                Analytics, que cuenta visitas sin cookies.
              </li>
              <li>
                <strong>En tu navegador</strong> (almacenamiento local): tu id de jugador, tu nombre, tus ajustes y lo que ya viste
                del juego.
              </li>
            </ul>
          </Item>

          <Item title="Lo que no guardamos">
            <ul>
              <li>
                <strong>El chat, los mensajes privados y el chat de crew</strong> se reparten en vivo y no se guardan en nuestros servidores. La
                única excepción: si alguien reporta un mensaje, ese mensaje queda guardado para que lo revise un moderador.
              </li>
              <li>
                <strong>Los clips y las fotos</strong> (modo foto) se hacen y quedan en tu dispositivo. No los subimos a ningún
                lado; si los compartís, los compartís vos.
              </li>
              <li>
                <strong>La voz</strong> (abierta o solo para tu crew) va directo entre jugadores (conexión par a par) y no pasa
                ni se graba en nuestros servidores.
              </li>
            </ul>
          </Item>

          <Item title="Algo importante sobre la voz">
            <p>
              Para hablar par a par, tu navegador y el del otro jugador intercambian sus direcciones de red (IP). Eso quiere decir
              que <strong>un jugador con quien activás la voz puede ver tu IP</strong>. Para conectar se usan servidores STUN de
              Google. Si no querés esto, no actives la voz.
            </p>
          </Item>

          <Item title="Para qué los usamos">
            <ul>
              <li>Hacer funcionar el juego: guardar tu progreso, mostrarte a los demás y armar el ranking.</li>
              <li>Saber cuánta gente juega y vuelve, para mejorar el juego.</li>
              <li>Moderar: borrar contenido que rompe los términos y frenar trampas.</li>
              <li>
                Revisar reportes: cuando reportás un mensaje o un graffiti, guardamos qué reportaste (el texto o los trazos, el
                nombre y el id del jugador reportado) y un código que te identifica como quien reportó. Se guardan los últimos
                500 reportes; los que ya se revisaron se borran.
              </li>
              <li>
                Revisar graffitis automáticamente: cuando terminás de pintar, armamos una imagen en blanco y negro de esa pieza (solo
                los trazos, sin tu nombre ni tu id) y se la mandamos a Anthropic, que la mira con su IA para ver si tiene dibujos
                sexuales, símbolos de odio, insultos o datos personales. Si los tiene, la borramos y queda un reporte con la imagen para
                los moderadores.
              </li>
            </ul>
            <p>No vendemos tus datos, no mostramos publicidad y no los usamos para perfilarte.</p>
          </Item>

          <Item title="Con quién se comparten">
            <p>
              Solo con los servicios que hacen andar el juego: Vercel (la web), Render (el servidor multijugador), Neon (la base de
              datos), Google (el login) y Anthropic (la revisión automática de graffitis, que recibe solo la imagen de la pieza). Están en Estados Unidos, así que tus datos pueden guardarse allá, bajo sus propias
              medidas de seguridad. Estos servicios pueden registrar datos técnicos de cada conexión, como la IP, por seguridad.
            </p>
          </Item>

          <Item title="Cookies">
            <p>
              Usamos solo cookies necesarias: una para mantener tu sesión de Google iniciada (dura hasta 180 días), otras de un
              solo uso durante el login y una que recuerda que en este navegador ya hubo una cuenta (dura un año y no dice cuál), para
              que nadie cobre dos veces una invitación. No usamos cookies de publicidad ni de seguimiento.
            </p>
          </Item>

          <Item title="Bloqueos">
            <p>Si bloqueás a alguien, la lista de bloqueados se guarda solo en tu navegador.</p>
          </Item>

          <Item title="Cuánto tiempo">
            <p>
              Guardamos tu cuenta y tu progreso mientras el juego exista o hasta que los borres. Los graffitis pueden borrarse en
              cualquier momento, cuando se limpia el park o por moderación.
            </p>
          </Item>

          <Item title="Borrar tu cuenta">
            <p>
              En el menú de pausa está <strong>&quot;Borrar mi cuenta&quot;</strong> (con doble confirmación). Borra al instante y
              para siempre tu perfil, tus monedas, compras, tablas, ropa, quests y logros, tu lugar en todos los rankings, tus
              graffitis, tus fantasmas, tu lugar en tu crew (si eras quien la armó, pasa al miembro más antiguo) y el vínculo con tu cuenta de Google, además de todo lo que el juego guardó en tu navegador. Tus métricas de
              uso quedan contadas pero bajo un código nuevo al azar que ya no lleva a vos. Los reportes que hiciste o que te
              hicieron se mantienen hasta que un moderador los revise.
            </p>
          </Item>

          <Item title="Tus derechos">
            <p>
              Podés borrar todo vos mismo desde el juego, o pedir ver, corregir o borrar tus datos escribiendo a {contact}. Te respondemos dentro de los plazos de la Ley
              25.326 (10 días corridos para el acceso, 5 días hábiles para corregir o borrar). Si no te respondemos bien, podés
              reclamar ante la <strong>Agencia de Acceso a la Información Pública</strong> (AAIP), que es la autoridad de
              control de la Ley 25.326 de Protección de los Datos Personales. Si vivís en la Unión Europea, tenés además los
              derechos del RGPD.
            </p>
          </Item>

          <Item title="Menores">
            <p>
              SESH es para mayores de {MIN_AGE} años. Si tenés menos, solo podés jugar con permiso de tu mamá, papá o quien te
              cuide. No juntamos a propósito datos de menores de {MIN_AGE}; si sos adulto y creés que un chico nos dio datos, escribinos y
              los borramos.
            </p>
          </Item>

          <Item title="Cambios">
            <p>Si cambiamos esta política, actualizamos la fecha de arriba y, si el cambio es importante, lo avisamos en el juego.</p>
          </Item>
        </Section>

        <Section id="terminos" title="Términos y condiciones">
          <Item title="Aceptación">
            <p>
              Al jugar SESH aceptás estos términos y la política de privacidad. Si no estás de acuerdo, no uses el juego. Es un
              juego gratuito, ofrecido &quot;tal como está&quot;: puede tener errores, cambiar o dejar de funcionar.
            </p>
          </Item>

          <Item title="Edad">
            <p>
              Tenés que tener al menos {MIN_AGE} años para crear una cuenta y usar el chat y la voz. Si tenés menos, necesitás el
              permiso de un adulto responsable, que acepta estos términos por vos.
            </p>
          </Item>

          <Item title="Convivencia en el park">
            <p>Como en cualquier park, hay códigos. No se permite:</p>
            <ul>
              <li>Insultar, acosar, amenazar o discriminar a otros jugadores.</li>
              <li>Publicar contenido sexual, violento, de odio o ilegal (en el chat, en graffitis, en tablas o en tu nombre).</li>
              <li>Compartir datos personales tuyos o de otros (teléfono, dirección, redes) por el chat o los mensajes privados.</li>
              <li>Hacerse pasar por otra persona.</li>
              <li>Hacer trampa, usar bugs a propósito, bots o modificar el juego o sus pedidos al servidor.</li>
              <li>Hacer spam o publicidad.</li>
            </ul>
            <p>
              Como en el park hay chicos, el juego tapa automáticamente los insultos y las malas palabras del chat, los mensajes
              privados y el chat de crew, y no acepta nombres de jugador, de tabla ni de crew con insultos o contenido sexual. Un
              moderador puede cambiarle el nombre a un jugador cuando el suyo rompe estas reglas. Los graffitis también se revisan solos:
              si uno no va, se borra, y si te borramos tres en un día, no podés pintar por 24 horas. Podemos borrar contenido y
              suspender o bloquear jugadores que rompan estas reglas, sin aviso previo. Para reportar un
              mensaje o un graffiti usá el botón de reportar del juego; para cualquier otra cosa escribí a {contact}. Si alguien te
              molesta, podés bloquearlo desde su menú.
            </p>
          </Item>

          <Item title="Tu contenido">
            <p>
              Lo que creás en el juego (graffitis, tablas, tu nombre, el de tu crew, tus clips y fotos) sigue siendo tuyo, pero nos das permiso gratuito para
              mostrarlo dentro del juego a los demás jugadores y en material de difusión de SESH. Sos responsable de que no
              infrinja derechos de otros (marcas, logos, imágenes ajenas).
            </p>
          </Item>

          <Item title="Monedas, tablas y desbloqueables">
            <ul>
              <li>Las monedas se ganan jugando. Son puntos del juego: no son dinero, no tienen valor fuera de SESH y no se pueden comprar, vender, canjear por plata ni transferir a otros jugadores.</li>
              <li>Lo que desbloqueás (personajes, tablas, latas, colores) es una licencia para usarlo dentro del juego, no una propiedad.</li>
              <li>Podemos ajustar precios y premios, o corregir saldos que vengan de errores o trampas.</li>
              <li>Si jugás como invitado no ganás monedas ni se guarda tu progreso.</li>
            </ul>
          </Item>

          <Item title="Cuenta">
            <p>
              Entrás con tu cuenta de Google. Cuidala: lo que pase con tu sesión es tu responsabilidad. Podés dejar de jugar
              cuando quieras y borrar tu cuenta desde el menú de pausa (&quot;Borrar mi cuenta&quot;).
            </p>
          </Item>

          <Item title="Propiedad del juego">
            <p>
              El juego, su código, su arte, sus personajes, su música y la marca SESH son de {OWNER}. No podés copiarlos ni usarlos
              fuera del juego sin permiso. Los clips que grabás podés compartirlos libremente.
            </p>
            <p>
              El park está inspirado en el skatepark de Villa Luro (Buenos Aires). SESH es un proyecto independiente y no está
              asociado a ningún organismo público ni marca.
            </p>
          </Item>

          <Item title="Responsabilidad">
            <p>
              En la medida en que lo permita la ley, no respondemos por pérdidas de progreso, cortes del servicio ni por lo que
              publiquen otros jugadores. Nada de esto limita tus derechos como consumidor bajo la ley argentina.
            </p>
          </Item>

          <Item title="Ley aplicable">
            <p>
              Estos términos se rigen por las leyes de la República Argentina. Para cualquier conflicto son competentes los
              tribunales ordinarios de la Ciudad Autónoma de Buenos Aires, sin perjuicio de los derechos que te da la ley de
              defensa del consumidor de elegir el tribunal de tu domicilio.
            </p>
          </Item>
        </Section>
      </div>
    </main>
  );
}
