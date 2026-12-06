ALTER TABLE otp_challenges ADD CONSTRAINT otp_challenge_invitation_unique UNIQUE(id,invitation_id);
ALTER TABLE auth_mail ADD CONSTRAINT auth_mail_challenge_invitation_fk
 FOREIGN KEY(challenge_id,invitation_id) REFERENCES otp_challenges(id,invitation_id);
