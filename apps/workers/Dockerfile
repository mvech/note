FROM node:20-alpine
WORKDIR /workspace
COPY package*.json ./
COPY apps/workers/package*.json ./apps/workers/
RUN npm install
COPY . .
CMD ["npm", "run", "dev", "--workspace", "@docwiz/workers"]
