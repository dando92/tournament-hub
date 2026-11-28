import { CanActivate, ForbiddenException, Injectable } from '@nestjs/common';

@Injectable()
export class RegistrationOpenGuard implements CanActivate {
    // ponytail: sign-up is closed unless REGISTRATION_OPEN=true; replace with an invite flow if accounts are needed again
    canActivate(): boolean {
        if (process.env.REGISTRATION_OPEN !== 'true') {
            throw new ForbiddenException('Registration is closed.');
        }

        return true;
    }
}
