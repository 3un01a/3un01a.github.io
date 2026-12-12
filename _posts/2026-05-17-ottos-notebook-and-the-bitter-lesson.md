---
title: otto's notebook and the bitter lesson
title_ja: オットーの手帳と、苦い教訓
content_ja: ottos-notebook-and-the-bitter-lesson.md   # Japanese body, in _includes/ja/
date: 2026-05-17
tags: [AI, philosophy, memory]
description: the bitter lesson has a Descartes problem
image: /assets/img/blog/ottos-notebook.jpg
image_alt: An anime figure in a yellow raincoat sits on the pages of a giant open notebook beside a seaside town at dusk
---

As an Applied AI Research Engineer (aka applied epistemology) at [Plastic Labs](https://plasticlabs.ai/), lately one question keeps me up at night. The more I sit with it the more I suspect it's actually a philosophy problem masquerading as an engineering question.

In AI right now, when people talk about giving models memory, there are roughly two camps. The [bitter-lesson](http://www.incompleteideas.net/IncIdeas/BitterLesson.html)-pilled folks think memory should live in the weights—scale the model, train on more data, let the parameters absorb what they need to absorb - and the rest is trivial. The harness folks think you have to engineer memory into systems around the model: vector stores, RAG pipelines, scratchpads, agent frameworks. The model is the mind; the harness is everything else.

Looking at this debate flooding my X timeline for quite some time, the more I started looking at it, the more it starts to resemble the [mind-body problem](https://oecs.mit.edu/pub/7fjwb5k3/release/1).

## the cartesian setup
Descartes thought mind and body were fundamentally different substances. Mind is non-physical, body is physical, and somehow they interact. Though he never really solved how, the pineal gland is the famous handwave for this. The Monists pushed back: there's only one kind of stuff, and mental states are just configurations of the physical substrate. No interaction problem because there's nothing for two different substances to do.

The parallels between this and the current debate around parameteric models vs harnesses are *almost* identical.

The harness approach is dualist by design. You have a model responsible for "thinking" and a separate engineered substrate for external state. They communicate through interfaces like embeddings, retrieval systems, and tool calls. Like Cartesian dualism, harness architectures inherit an interaction problem. How does a continuous latent representation map coherently onto discrete external memory? Why do retrieved chunks often feel appended to reasoning rather than constituting part of it?

These so-called "hand-crafted" engineered harness implementations are often treated as opinionated implementation details. However, this points to something much more fundamental. Harness systems still need an answer to the same question dualism never fully resolved: how two fundamentally different substrates produce a unified process.

The bitter lesson camp is the monist counterpart. Memory just is a configuration of weights; the substrate is sufficient; stop trying to bolt on separate machinery. And like materialists, they face the hard problem in a new form: if a fact is "stored" in a 70B network, where exactly is it? Why can't we surgically edit it without breaking ten other things?

## where the dichotomy breaks...
This dualism/monism framing got me pretty far but eventually it started to chafe and break down... Both positions presuppose that the right question is "what kind of stuff is the cognition made of, and where does it live?" That's a substance question... and I think the substance question is the wrong question.

What broke me out of it was Clark and Chalmers' [extended mind thesis](https://www.alice.id.tue.nl/references/clark-chalmers-1998.pdf). Their 1998 paper opens with "Where does the mind stop and the rest of the world begin?" and the answer is that the skull is not a principled boundary. Their thought experiment: Otto has Alzheimer's and keeps a notebook of facts he consults constantly. Inga remembers the same facts biologically. Clark and Chalmers argue Otto's notebook is genuinely part of his memory—not because it's coupled to his cognition, but because it plays the same functional role biological memory plays for Inga. Reliably available, automatically endorsed, frictionless to access. Those conditions are doing the constitutive work.

When this idea is applied to AI and the harness-vs-parameter dichotomy stops making sense in its usual form. Asking "is the memory in the weights or the vector store" becomes as confused as asking "is Otto's memory in his brain or his notebook?" The right answer is that memory is constituted by the coupled system, and which substrate "really" holds it is a question we inherited from Cartesian intuitions we should have outgrown.

## why we conflate "memory" constantly
Once this perspective started to hit my head, I noticed something else. The word "memory" in AI is doing way too much work and is conflating many of the various research areas within AI. We use it for weights ("the model memorized this fact"), context windows ("its short-term memory"), KV caches, retrieved embeddings, agent scratchpads, cross-session features. These things have wildly different dynamics, timescales, and failure modes, but we lump them all under "memory" because they share the abstract property of "past information affecting present behavior."

The philosophical framing explains why this happens.

We're taking a folk-psychological (and also anthropomorphic) concept which was already fuzzy in humans to begin with, where memory bundles working, semantic, episodic, and procedural systems, and extrapolating it beyond AI substrates where the unity dissolves entirely. The substance metaphysics makes it worse: if memory is a thing in a place, then anywhere you can store information starts to look like memory. The location framing makes radically different mechanisms look like instances of the same kind.

And then both sides of the debate have rhetorical incentives to keep the word fuzzy. Bitter lesson folks want to say "the model has memory in its weights, you don't need anything else." Harness folks want to say "the model has no real memory, we have to build it." Both are using "memory" as a rhetorical resource. Nobody disambiguates because the ambiguity is doing work for them.

The disambiguation I think actually matters is two-dimensional: substrate dynamics (parameter-encoded vs. context-conditioned vs. retrieval-mediated vs. externally persisted) crossed with integration status (mere tool use vs. constitutive coupling, judged by something like the Clark/Chalmers conditions). A vector store the model consults skeptically is one kind of thing. A tightly co-trained retrieval system the model automatically endorses is a different kind of thing. Weights the model can't distinguish from its own representations are a third. Currently all three get called "memory" and we lose the ability to think clearly about any of them.

## what I actually think now
The synthesis I keep landing on isn't that one camp is right. It's that both are operating with a substance-metaphysical frame that's holding the field back.

The bitter lesson is correct within its domain. Avoid hand-engineered features where scale and training are sufficient to discover structure. But it overreaches when it assumes the substrate itself is where cognition resides. The harness camp is right that external resources can participate in cognition. The mistake is treating participation as attachment. A vector store queried on demand is closer to looking something up than incorporating it into the cognitive process itself.

What I envision the next phase looks like a symbiotic design between the training procedures and architectures where the model and its environmental coupling are shaped together until the coupling becomes transparent. Ready-to-hand in Heidegger’s sense. Automatically endorsed in Clark and Chalmers’ sense. The objective is no longer a model with access to retrieval, but a system trained such that retrieval, memory, and inference operate as one process. At that point, asking where the model ends and the environment begins stops being a meaningful question.

Practically, this means stop asking "scale or scaffold?" That question presupposes the substance frame. Start asking what kind of coupling between learned weights and environmental resources actually rises to constitution. The integration problem is the engineering problem. Everything else is choosing which side of a false dichotomy to die on.

The bitter lesson will keep winning the substrate question. I'm fine with that. I just don't think the substrate question is the interesting one anymore.