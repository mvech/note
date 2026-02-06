FROM node:20-alpine
WORKDIR /workspace
COPY package*.json ./
COPY apps/api/package*.json ./apps/api/
COPY packages/shared-types/package*.json ./packages/shared-types/
RUN npm install
COPY . .
CMD ["npm", "run", "dev", "--workspace", "@docwiz/api"]
