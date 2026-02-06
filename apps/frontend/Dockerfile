FROM node:20-alpine
WORKDIR /workspace
COPY package*.json ./
COPY apps/frontend/package*.json ./apps/frontend/
RUN npm install
COPY . .
CMD ["npm", "run", "dev", "--workspace", "@docwiz/frontend"]
