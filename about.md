---
layout: default
title: about
permalink: /about/
intro_title: about
intro_title_ja: アバウト
---
{%- comment -%}
  Bio paragraphs are plain text (no links/markup) so the EN/JA switch can
  swap them: edit data-en and data-ja together, and keep the element's own
  text the same as data-en (it's what shows before the script runs).
{%- endcomment %}

<p class="bio" lang="en" data-en="3un01a is an AI research engineer who takes ideas from research to production — spanning large language models and agentic systems, reasoning and evaluation, privacy-preserving and federated learning, time-series forecasting, and the large-scale data and ML infrastructure that makes them work." data-ja="3un01aは、研究からプロダクトまでを一貫して手がけるAIリサーチエンジニア。大規模言語モデルやエージェントシステム、推論と評価、プライバシー保護・連合学習、時系列予測、そしてそれらを支える大規模なデータ・機械学習基盤まで、幅広い領域に取り組んでいる。">3un01a is an AI research engineer who takes ideas from research to production — spanning large language models and agentic systems, reasoning and evaluation, privacy-preserving and federated learning, time-series forecasting, and the large-scale data and ML infrastructure that makes them work.</p>

<p class="bio" lang="en" data-en="Currently building where AI meets real-world industries: co-founder and VP of AI at a stealth startup, co-founder and CTO of Asset Signal — the decision layer for real estate asset management — and a founding AI engineer at AiHUB in Tokyo, bringing generative AI and agents into Japanese anime production. Previously a founding AI research engineer at Plastic Labs, working on reasoning models and agent infrastructure, and six years at IBM Research’s Almaden lab — named an IBM Master Inventor, with work ranging from federated learning to the data infrastructure behind the IBM Granite models." data-ja="現在は、AIと実社会の産業が交わる領域で事業をつくっている。ステルススタートアップの共同創業者兼VP of AI、不動産アセットマネジメントの意思決定を支えるAsset Signalの共同創業者兼CTO、そして東京のAiHUBでは創業メンバーのAIエンジニアとして、日本のアニメ制作に生成AIとエージェントを取り入れている。以前はPlastic Labsの創業メンバーとして推論モデルとエージェント基盤の研究開発に携わり、その前の約6年間はIBM Researchのアルマデン研究所に在籍。IBM Master Inventorに選ばれ、連合学習からIBM Graniteモデルを支えるデータ基盤まで、幅広い研究開発を手がけた。">Currently building where AI meets real-world industries: co-founder and VP of AI at a stealth startup, co-founder and CTO of Asset Signal — the decision layer for real estate asset management — and a founding AI engineer at AiHUB in Tokyo, bringing generative AI and agents into Japanese anime production. Previously a founding AI research engineer at Plastic Labs, working on reasoning models and agent infrastructure, and six years at IBM Research’s Almaden lab — named an IBM Master Inventor, with work ranging from federated learning to the data infrastructure behind the IBM Granite models.</p>


<dl class="rows contact-rows">
  <dt data-en="email" data-ja="メール">email</dt>
  <dd><a href="mailto:{{ site.email }}">{{ site.email }}</a></dd>
  <dt>github</dt>
  <dd><a href="https://github.com/{{ site.author }}">@{{ site.author }}</a></dd>
  <dt>scholar</dt>
  <dd><a href="https://scholar.google.com/citations?user=WZGuM0wAAAAJ&amp;hl=en">Google Scholar</a></dd>
</dl>
