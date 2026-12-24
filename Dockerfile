# One server for the website, the API and the simulated fleet. It needs no database and no key to start:
#   docker build -t mohar . && docker run --rm -p 8787:8787 --env-file .env.example mohar
FROM node:26-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server/src server/src
COPY web web
COPY firmware/mohar_agent.wasm firmware/mohar_agent.wasm
RUN mkdir data && chown node data
USER node
EXPOSE 8787
CMD ["npm", "start"]
