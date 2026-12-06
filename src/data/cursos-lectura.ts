/**
 * Borrador inicial de la lectura de cada módulo (dic-2026, decisión de Sebas).
 *
 * Mientras no haya videos, cada módulo se lee en la web. Ceci escribe o corrige
 * el texto en /admin → Cursos (tabla `contenido_cursos`); lo que cargue ahí
 * reemplaza este borrador. Si un módulo no tiene nada (ni acá ni en el panel),
 * la alumna ve "Contenido en preparación".
 *
 * "Aprende a Ver tu Ser": sale del guion de Ceci (Cursos/1. …docx), adaptado a
 * lectura y con las correcciones legales de la devolución (Cursos/Devolucion-
 * cursos.md). Sin su título universitario ni años de práctica: los confirma ella.
 * "Automaquillaje Consciente": no tiene guion todavía → vacío.
 *
 * Formato (el mismo del editor del panel): párrafos separados por una línea en
 * blanco, "## Subtítulo", "- " listas, "1. " listas numeradas, "> " recuadro de
 * nota, **negrita**, *cursiva* y [texto](https://link).
 */
export const LECTURA_INICIAL: Record<string, Record<string, string>> = {
  'aprende-a-ver-tu-ser': {
    m1: `Te doy la bienvenida a *Aprende a Ver tu Ser*. Soy Cecilia Gutiérrez, cosmetóloga médica. En la consulta veo un patrón que se repite: personas que invierten mucho dinero y tiempo en productos, pero cuya piel se ve cada vez más apagada, reactiva o congestionada.

A eso lo llamo **la ilusión del exceso**: creer que sumar diez pasos por día equivale a cuidar mejor la piel.

## Tu piel no es un lienzo pasivo

Es un órgano vivo, protegido por una emulsión natural llamada **manto ácido**, con un pH que suele estar entre 4,5 y 5,5.

Cuando usamos limpiadores alcalinos, tónicos astringentes, exfoliantes químicos todos los días y varios sérums superpuestos sin criterio, ese manto se altera y se debilita. Con el tiempo, eso puede mantener la piel en un estado de irritación de bajo grado.

## Lo que vas a aprender

En este curso vas a recuperar tu autonomía para elegir por principio activo y por lo que tu piel necesita de verdad, dejando atrás el ruido del marketing.

> Este curso tiene fines educativos y no reemplaza una consulta personalizada ni médica cuando haga falta.`,

    m2: `Para cuidar tu piel, primero tenés que aprender a observarla, sin filtros ni juicios.

## Deshidratación no es lo mismo que piel seca

- **Deshidratación:** es falta de agua en la capa más superficial de la piel (lo que se mide como pérdida de agua transepidérmica, o TEWL). Puede pasar incluso en pieles grasas o con brillo.
- **Sequedad:** es falta de lípidos propios de la piel (ceramidas, colesterol y ácidos grasos).

## Tu protocolo de auto-observación

Mañana a primera hora:

1. Lavá tu rostro solo con agua tibia o con un limpiador suave (syndet).
2. Secalo apoyando una toalla limpia, sin frotar.
3. Esperá 15 minutos frente a una ventana con luz natural, sin aplicar ningún producto.
4. Observá si hay tirantez en los pómulos, brillo en la zona T, rojez alrededor de la nariz o textura irregular.

Esas son las coordenadas reales de tu piel hoy. Anotalas en el test del cuaderno de trabajo.

> Si notás rojez persistente, ardor o granitos que no se van, consultá con un profesional.`,

    m3: `Llegó el momento de vaciar tu baño sobre una mesa bien iluminada.

## Tres grupos

- **Se queda:** lo que usás, te sienta bien y está en fecha.
- **En pausa:** lo que tiene sentido en otra estación.
- **Se descarta:** lo vencido, oxidado o que te irrita.

Revisá el símbolo del envase abierto (PAO: 6M, 12M…). Fijate también si algún sérum antioxidante, como la vitamina C, cambió a un color ámbar oscuro u ocre: eso indica que se oxidó y ya no conviene usarlo.

## Superposiciones innecesarias

Buscá, por ejemplo, tres productos distintos con niacinamida, o ácidos exfoliantes y retinoides usados la misma noche. En el cuaderno tenés la tabla de combinaciones a no superponer.

## Cómo leer una etiqueta (INCI)

Los ingredientes se ordenan de mayor a menor concentración. Si un producto promete ácido hialurónico o péptidos, pero aparecen al final de una lista de treinta ingredientes, después del perfume y los conservantes, probablemente estés pagando más por el marketing que por el activo.

> Sumá un producto nuevo por vez y probalo primero unos días en una zona chica.`,

    m4: `Una rutina de autor se sostiene sobre cuatro pilares:

1. **Higiene** respetuosa del pH.
2. **Reparación** de la barrera.
3. **Un activo** elegido según tu objetivo.
4. **Fotoprotección** de amplio espectro.

## Día y noche

- **De día** priorizamos la defensa: frente a la radiación UV, la luz visible y el estrés oxidativo.
- **De noche** acompañamos los procesos naturales de reparación y renovación de la piel.

## Tu piel dialoga con el clima

La humedad y la radiación de enero en Uruguay no tienen nada que ver con el viento frío y la calefacción de julio. Adaptar las texturas de tus productos a cada estación es una de las claves para acompañar a tu piel todo el año.

> Si estás embarazada, buscando un embarazo o amamantando, consultá antes de usar retinoides (retinol, retinaldehído) o ácidos exfoliantes.

## Tu próximo paso

Completá tu cuaderno de trabajo. Y si querés que miremos juntas tu caso de forma personalizada, nos encontramos en consulta o dentro del Club de las Estaciones.`,
  },
};
