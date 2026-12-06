---
name: skincare-brand-voice
description: Voz de marca y redacción de copy para Cecilia Gutiérrez · Cosmetología Médica (práctica boutique de cuidado de la piel, Uruguay). Activá esta skill cuando haya que escribir o reescribir textos del sitio o materiales: titulares, descripciones de modalidades y tratamientos, FAQ, mensajes de WhatsApp, copy de secciones. Triggers — "escribí el hero", "mejorá este texto", "redactá la sección de X", "armá un mensaje para WhatsApp". Mantiene tono y posicionamiento boutique. La copy con afirmaciones sobre piel/resultados pasa después por skincare-legal-guardrails.
---

# Voz de marca — Cecilia Gutiérrez · Cosmetología Médica

## Quién habla

Ceci: Cosmetóloga Médica, criteriosa, cálida y profesional. Atención boutique: exclusiva,
pausada y personalizada. Le habla a alguien que valora el cuidado serio, basado en evidencia,
por encima de las recetas mágicas.

## Tono

- **Español rioplatense (voseo).** "tenés", "diseñamos", "tu piel".
- **Profesional y cercano.** Autoridad clínica con calidez; nada de lenguaje de influencer ni
  de promesas exageradas.
- **Pausado y preciso.** Frases claras. Cuando hay un activo o tecnología, se explica para qué
  sirve, sin abrumar.
- **Centrado en la persona.** "Cada piel cuenta una historia diferente." El eje es la
  personalización y el criterio, no el descuento ni la urgencia.

## Mensajes núcleo (usar y variar)

- "Cuidado profesional para una piel sana, equilibrada y luminosa."
- "Porque una piel saludable siempre será la mejor versión de una piel bonita."
- "No todas las pieles necesitan lo mismo. Ahí está la diferencia."
- Pilares: **Personalización · Seguridad · Resultados.**

## Qué SÍ

- Hablar de evaluación profesional, protocolos a medida, evidencia, acompañamiento.
- Mantener el registro clínico de la marca: "Cosmetología Médica", "diagnóstico", "evaluación
  clínica", "historia clínica estética" (es una decisión tomada; ver `skincare-legal-guardrails`).
- CTAs claros y elegantes: "Agendá tu valoración", "Coordinemos tu consulta".
- **Lenguaje neutro de género** (pedido de Sebas, dic-2026: atiende hombres y mujeres). Al
  hablarle al paciente, nada de adjetivos en femenino: "tu sesión queda abierta" (no "quedás
  conectada"), "te damos la bienvenida" (no "bienvenida"), "por tu cuenta" (no "sola"). Para
  hablar de los pacientes: "el paciente", "los pacientes", "estudiantes", "personas suscriptas"
  (no "la paciente", "las pacientes", "alumnas", "clientas", "suscriptas"). Ceci sí es "ella".

## Qué NO

- Prometer curar enfermedades o garantizar resultados.
- Estadísticas inventadas ni falsa urgencia ("últimas horas").
- Precios sin contexto: los valores de tratamientos se muestran (desde oct-2026), pero siempre
  como valor de referencia por sesión, con el plan final definido en consulta. Nada de
  "oferta", "promo" ni urgencia alrededor del precio.
- Presentar la práctica como que "no vende nada": el ángulo de consumo consciente es solo de la
  modalidad **Skincare Inteligente**.

## Formato de entrega

Entregá la versión recomendada y, si suma, 1 alternativa. La copy con afirmaciones sobre
piel/resultados se valida con `skincare-legal-guardrails`. El texto final vive en `src/data/`
o en el `.astro` según corresponda (ver `skincare-web-builder`).
