💈 Iris Barber
![CI - Build & Quality Check](https://github.com/willianwsd/iris-barber/actions/workflows/ci.yml/badge.svg)
Sistema PWA (Progressive Web App) mobile-first desenvolvido para o agendamento de cortes e gestão financeira individual de barbeiros. O projeto foi construído com foco em performance, simplicidade no uso diário pelo celular e isolamento seguro de dados.

✨ Funcionalidades

👤 Área do Cliente

Visualização de serviços, valores e horários disponíveis por barbeiro.

Agendamento rápido e responsivo otimizado para dispositivos móveis.

Acompanhamento e gerenciamento dos horários marcados.

✂️ Área do Barbeiro

Gestão individual de agenda, horários e serviços.

Controle financeiro e acompanhamento de atendimentos realizados.

Isolamento de dados por usuário através de políticas de segurança (RLS).

📱 Experiência PWA

Instalável diretamente na tela inicial do celular (Android e iOS).

Interface leve e rápida com carregamento otimizado.

🛠️ Tecnologias Utilizadas

Front-end: React, Vite, TypeScript

Back-end & Banco de Dados: Supabase (PostgreSQL, Auth e Row Level Security)

Hospedagem / Deploy: Cloudflare Pages / Vercel

🚀 Como executar o projeto localmente

Pré-requisitos

Node.js (versão 18 ou superior)

Conta configurada no Supabase

Passo a passo

Clone o repositório:

git clone https://github.com/willianwsd/iris-barber.git
cd iris-barber

Instale as dependências:

npm install

Configure as variáveis de ambiente: Crie um arquivo .env na raiz do projeto com as suas credenciais do Supabase:

VITE_SUPABASE_URL=sua_url_do_supabase
VITE_SUPABASE_ANON_KEY=sua_chave_anon_do_supabase

Inicie o servidor de desenvolvimento:

npm run dev

Build para produção:

npm run build
## 🔄 CI/CD

- **Integração Contínua (GitHub Actions):** validação automática de tipos TypeScript (`tsc --noEmit`), build de produção (`vite build`), auditoria de dependências (`npm audit`) e geração de artefato a cada `push` ou `pull request` na branch `main`.
- **Entrega Contínua (Vercel):** deploy automático em nuvem a partir da branch principal.
🔒 Segurança

Variáveis sensíveis protegidas via .env (ignoradas no versionamento).

Regras de acesso e isolamento de registros aplicadas diretamente no banco de dados com Row Level Security (RLS) no Supabase.

👨‍💻 Autor

Desenvolvido por Willian Wallace — GitHub
