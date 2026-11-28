import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';

type Identity = { id?: string; isAdmin?: boolean };

const NOBODY = '00000000-0000-0000-0000-000000000000';

export function tokenFor(app: INestApplication, { id = NOBODY, isAdmin = false }: Identity = {}): string {
    return app.get(JwtService, { strict: false }).sign({ sub: id, username: 'test', isAdmin });
}

// For suites about what a write does rather than about who may ask for it.
export function asAdmin(app: INestApplication) {
    return request.agent(app.getHttpServer()).set('Authorization', `Bearer ${tokenFor(app, { isAdmin: true })}`);
}
